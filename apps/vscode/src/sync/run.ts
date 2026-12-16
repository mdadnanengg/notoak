// One sync run (docs/15-sync-engine.md): this computer's note changes are committed, the other side
// is fetched and joined to them without a conflict marker ever reaching a file, and the result is
// pushed. Only note files, as the storage contract defines them, are ever staged or written.

import { existsSync } from "node:fs";
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";

import {
  isNoteFile,
  kindOf,
  nameFromTitle,
  parse,
  shownTitle,
} from "../format";
import {
  checkGit,
  gitIn,
  meaningOf,
  runGit,
  Stop,
  type Git,
  type Reason,
} from "./git";

export interface Options {
  /** The repository's visibility as the caller found it; "public" pauses. */
  visibility?: "public" | "private" | "unknown";
  /** Apply the other side even when it removes many notes. */
  apply?: boolean;
  /** This computer's name, used in commit messages and in second versions' names. */
  device?: string;
  /** The first run after setup: the repository may already hold notes with a history of their own. */
  first?: boolean;
  /** Tests only: end the run after this step, as if it had been stopped there. */
  stopAfter?: "commit" | "fetch" | "write" | "merge";
}

export interface Result {
  state: "synced" | "offline" | "paused" | "busy" | "stopped";
  /** Each note that now has a second version beside it, and that version's path. */
  twoVersions: Copy[];
  reason?: Reason;
  message?: string;
}

interface Copy {
  note: string;
  copy: string;
}

// The first try and three more after a push refused because another computer pushed in between.
const ATTEMPTS = 4;
const MANY_REMOVED = 20;
const LOCK_AGE = 120_000;
// Files a repository may hold beside notes and still be accepted at the first run.
const ALLOWED = /^(\.gitignore|\.gitattributes|(readme|license)(\.[^/]*)?)$/i;
// Attributes outrank every setting, and a `.gitattributes` in the repository is obeyed from the index.
// This line in the repository's own attributes file, which outranks any `.gitattributes`, keeps every
// note's bytes as they are and the join as git's own.
const ATTRIBUTES =
  "* -text -ident -filter !eol !working-tree-encoding !merge !conflict-marker-size";

export async function run(
  folder: string,
  options: Options = {},
): Promise<Result> {
  const twoVersions: Copy[] = [];
  try {
    await checkGit();
    if (options.visibility === "public") {
      throw new Stop("public", "The repository is public.");
    }
    const gitDir = join(folder, ".git");
    if (!existsSync(gitDir)) {
      throw new Stop("not-notoak", "The notes folder is not set up for sync.");
    }
    const unlock = await lock(gitDir);
    if (!unlock) return { state: "busy", twoVersions };
    try {
      await sync(folder, options, twoVersions);
    } finally {
      await unlock();
    }
    return { state: "synced", twoVersions };
  } catch (error) {
    const stop =
      error instanceof Stop
        ? error
        : new Stop(
            "other",
            error instanceof Error ? error.message : String(error),
          );
    if (stop.reason === "offline" || stop.reason === "stopped") {
      return { state: stop.reason, twoVersions, message: stop.message };
    }
    // Second versions already written stay listed, as for an upload that ends offline.
    return {
      state: "paused",
      twoVersions,
      reason: stop.reason,
      message: stop.message,
    };
  }
}

// The first run after setup: the branch is the repository's own, and its notes may have a history
// unrelated to this folder's. Run it again until it ends synced; after that, use `run`.
export function firstRun(
  folder: string,
  options: Options = {},
): Promise<Result> {
  return run(folder, { ...options, first: true });
}

async function sync(folder: string, options: Options, twoVersions: Copy[]) {
  const device = options.device ?? hostname();
  const git = gitIn(folder, await sshInBatchMode(folder));
  if (options.first) await takeBranch(git);
  const branch =
    (await git.call(["config", "notoak.branch"])).out.trim() || "main";
  await checkState(folder, git, branch);
  await setIdentity(git, device);
  await keepBytes(folder);
  const stopped = (step: Options["stopAfter"]) => {
    if (options.stopAfter === step)
      throw new Stop("stopped", `Stopped after ${step}.`);
  };

  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    await commitLocal(folder, git, device);
    stopped("commit");
    const incoming = await fetchOther(git, branch, options.first);
    stopped("fetch");
    const ours = await headOf(git);
    const { target, copies } = await bringTogether(
      folder,
      git,
      ours,
      incoming,
      device,
      options,
    );
    if (target === undefined) return; // an empty folder and an empty repository
    if (target !== ours) {
      // A note changed since this attempt's commit: begin again, so that change is committed first.
      if (!(await write(folder, git, ours, target, options.apply))) continue;
      stopped("write");
      // The branch moves only after the files are written: a run stopped in between finds the
      // written files as changes of its own next time, and joins them again without loss.
      await git.must([
        "update-ref",
        `refs/heads/${branch}`,
        target,
        ours ?? zero(target),
      ]);
    }
    twoVersions.push(...copies);
    stopped("merge");
    if (target === incoming || (await push(git, branch, target))) return;
  }
  throw new Stop(
    "other",
    "Notes kept changing during sync. Sync will try again.",
  );
}

// Stages this computer's changed note files, and only those, and commits them.
async function commitLocal(folder: string, git: Git, device: string) {
  const head = await headOf(git);
  // The index is set back to the last commit, keeping what git knows about unchanged files.
  await git.must(head ? ["read-tree", "-m", head] : ["read-tree", "--empty"]);
  const paths: string[] = [];
  for (const path of await changedFiles(git)) {
    if (kindOf(path) && isNoteFile(path, await sizeOf(join(folder, path)))) {
      paths.push(path);
    }
  }
  if (paths.length === 0) return;
  await git.must(
    [
      "--literal-pathspecs",
      "add",
      "-A",
      "--pathspec-from-file=-",
      "--pathspec-file-nul",
    ],
    paths.join("\0"),
  );
  if ((await git.call(["diff", "--cached", "--quiet"])).code === 0) return;
  await git.must(["commit", "-q", "-m", `Sync from ${device}`]);
}

// Every file that differs from the index: changed, removed, or not known to git and not ignored.
async function changedFiles(git: Git): Promise<Set<string>> {
  const listed = await git.must([
    "ls-files",
    "-z",
    "--modified",
    "--deleted",
    "--others",
    "--exclude-standard",
  ]);
  return new Set(listed.split("\0").filter(Boolean));
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await lstat(path)).size;
  } catch {
    return 0; // removed: its removal is staged
  }
}

// The other side's newest commit, or undefined when the repository has no such branch yet.
async function fetchOther(git: Git, branch: string, first = false) {
  const last = await git.call([
    "rev-parse",
    "-q",
    "--verify",
    `refs/remotes/origin/${branch}`,
  ]);
  const fetched = await git.call([
    "fetch",
    "-q",
    "--no-tags",
    "--no-recurse-submodules",
    "--refmap=",
    "origin",
    `+refs/heads/${branch}:refs/notoak/incoming`,
  ]);
  let incoming: string | undefined;
  if (fetched.code === 0) {
    incoming = (await git.must(["rev-parse", "refs/notoak/incoming"])).trim();
  } else if (!/couldn't find remote ref/i.test(fetched.err)) {
    throw new Stop(meaningOf(fetched.err), fetched.err.trim());
  }
  // What this computer fetched last must still be in the repository's branch.
  if (!first && last.code === 0) {
    const kept =
      incoming !== undefined &&
      (
        await git.call([
          "merge-base",
          "--is-ancestor",
          last.out.trim(),
          incoming,
        ])
      ).code === 0;
    if (!kept)
      throw new Stop("rewritten", "The repository's history was rewritten.");
  }
  if (incoming && first) await holdsOnlyNotes(git, incoming);
  if (incoming) {
    await git.must(["update-ref", `refs/remotes/origin/${branch}`, incoming]);
  }
  return incoming;
}

async function holdsOnlyNotes(git: Git, commit: string) {
  const listed = await git.must(["ls-tree", "-r", "-z", "--name-only", commit]);
  const other = listed
    .split("\0")
    .find((path) => path && !kindOf(path) && !ALLOWED.test(path));
  if (other !== undefined) {
    throw new Stop(
      "not-notoak",
      `The repository holds files that are not notes, such as ${other}.`,
    );
  }
}

// The commit both sides end at. A real clash is found without touching any file: `merge-tree` joins
// the two sides in git's object store, and each clashing note is then replaced in that result by
// this computer's version, with the other side's saved beside it as a second version.
async function bringTogether(
  folder: string,
  git: Git,
  ours: string | undefined,
  incoming: string | undefined,
  device: string,
  options: Options,
): Promise<{ target: string | undefined; copies: Copy[] }> {
  if (!incoming || !ours) return { target: ours ?? incoming, copies: [] };
  if (await isAncestor(git, incoming, ours))
    return { target: ours, copies: [] };
  if (await isAncestor(git, ours, incoming))
    return { target: incoming, copies: [] };

  // Without git's guess that a whole folder was renamed: it would store a marked join under a name
  // neither side has, or stop on a folder whose notes went to several folders.
  const args = [
    "-c",
    "merge.directoryRenames=false",
    "merge-tree",
    "--write-tree",
    "-z",
  ];
  if (options.first) args.push("--allow-unrelated-histories");
  const merged = await git.call([...args, ours, incoming]);
  if (merged.code !== 0 && merged.code !== 1) {
    throw new Stop("other", merged.err.trim() || "git merge-tree failed");
  }
  // The tree, the clashing paths' stages up to an empty field, then git's messages.
  const fields = merged.out.split("\0");
  const tree = fields[0] ?? "";
  const clashes = new Map<string, Map<string, Entry>>();
  let i = 1;
  for (; i < fields.length && fields[i] !== ""; i += 1) {
    const match = /^(\d+) ([0-9a-f]+) ([123])\t(.+)$/s.exec(fields[i]!);
    if (!match)
      throw new Stop(
        "other",
        `git merge-tree gave a line not understood: ${fields[i]}`,
      );
    const [, mode = "", oid = "", stage = "", path = ""] = match;
    const stages = clashes.get(path) ?? new Map();
    clashes.set(path, stages.set(stage, { mode, oid }));
  }
  if (merged.code === 1 && clashes.size === 0) {
    throw new Stop("other", "git merge-tree found a clash it did not name.");
  }
  // Each message is a count, that many paths, a type and a text.
  const collisions: string[][] = [];
  for (i += 1; i < fields.length - 1;) {
    const count = Number(fields[i]);
    if (!Number.isInteger(count) || count < 0) break;
    const paths = fields.slice(i + 1, i + 1 + count);
    const kind = fields[i + 1 + count];
    if (kind === "CONFLICT (rename involved in collision)")
      collisions.push(paths);
    // Git would move the file to `<name>~<commit>`, which is not a note.
    if (kind === "CONFLICT (file/directory)")
      throw new Stop(
        "other",
        `${paths.at(-1)} is a file on one computer and a folder on the other. Rename one of them, then run Notoak: Sync Now.`,
      );
    i += count + 3;
  }

  // Where git followed a move and the same lines changed, it can list its own join of the two texts,
  // with markers, as one side's file. Its first marker names one of this run's commits, which no
  // note a person wrote holds. Only such a file is replaced, by that side's own; clean joins stay.
  const marked = new RegExp(`^<{7,} (${ours}|${incoming})(:|$)`, "m");
  const replaced = new Set<string>();
  for (const [path, stages] of clashes) {
    for (const [stage, entry] of stages) {
      if (stage === "1") continue;
      if (!marked.test(await git.must(["cat-file", "blob", entry.oid])))
        continue;
      const own = await fileAt(git, stage === "2" ? ours : incoming, path);
      if (!own)
        throw new Stop(
          "other",
          `${path} cannot be joined: git marked both versions in one file.`,
        );
      stages.set(stage, own);
      replaced.add(`${stage}\0${path}`);
    }
  }
  // A note moved onto a name the other side also made: the moved note keeps the name and the other
  // side's file there becomes its second version. When git's join was replaced, the other side's
  // edit stays under the old name.
  const fromHere = new Set<string>();
  const movedHere = new Map<string, boolean>();
  for (const [moved = "", old = ""] of collisions) {
    if (!clashes.has(moved)) continue;
    const here = !(await fileAt(git, ours, old)); // this computer made the move
    movedHere.set(moved, here);
    if (!replaced.has(`${here ? "2" : "3"}\0${moved}`)) continue;
    const edited = await fileAt(git, here ? incoming : ours, old);
    if (edited) clashes.set(old, new Map([["2", edited]]));
  }
  for (const [moved, here] of movedHere) {
    const stages = clashes.get(moved)!;
    const mine = stages.get("2");
    const theirs = stages.get("3");
    if (here || !mine || !theirs) continue;
    clashes.set(
      moved,
      new Map([
        ["2", theirs],
        ["3", mine],
      ]),
    );
    fromHere.add(moved);
  }

  let joined = tree;
  const copies: Copy[] = [];
  if (clashes.size > 0) {
    // What the joined notes already hold, by path and by content.
    const inUse = new Set<string>();
    const texts = new Set<string>();
    for (const entry of (await git.must(["ls-tree", "-r", "-z", tree])).split(
      "\0",
    )) {
      const match = /^\d+ \w+ ([0-9a-f]+)\t(.+)$/s.exec(entry);
      if (!match) continue;
      inUse.add(match[2]!);
      if (!clashes.has(match[2]!)) texts.add(match[1]!);
    }
    for (const path of clashes.keys()) inUse.add(path);
    let entries = "";
    for (const [path, stages] of clashes) {
      const mine = stages.get("2");
      const theirs = stages.get("3");
      const keep = mine ?? theirs;
      entries += keep
        ? `${keep.mode} ${keep.oid}\t${path}\0`
        : `0 ${zero(tree)}\t${path}\0`;
      // A second version only for a real clash, and not when that text is already a note.
      if (!mine || !theirs || !kindOf(path) || texts.has(theirs.oid)) continue;
      const folderPath = path.slice(0, path.lastIndexOf("/") + 1);
      for (const name of await namesOnDisk(join(folder, folderPath)))
        inUse.add(folderPath + name);
      const copy = secondName(
        path,
        fromHere.has(path)
          ? device
          : await deviceOf(git, ours, incoming, path, theirs.oid),
        inUse,
      );
      inUse.add(copy);
      texts.add(theirs.oid);
      entries += `${theirs.mode} ${theirs.oid}\t${copy}\0`;
      copies.push({ note: path, copy });
    }
    // The joined tree is changed in an index of its own, never in the notes folder.
    const index = {
      GIT_INDEX_FILE: join(folder, ".git", "notoak-merge-index"),
    };
    await git.must(["read-tree", tree], undefined, index);
    await git.must(["update-index", "-z", "--index-info"], entries, index);
    joined = (await git.must(["write-tree"], undefined, index)).trim();
  }
  const message = `Sync from ${device}`;
  const commit = await git.must([
    "commit-tree",
    joined,
    "-p",
    ours,
    "-p",
    incoming,
    "-m",
    message,
  ]);
  return { target: commit.trim(), copies };
}

interface Entry {
  mode: string;
  oid: string;
}

// The file at `path` in `commit`, or undefined when there is none.
async function fileAt(
  git: Git,
  commit: string,
  path: string,
): Promise<Entry | undefined> {
  const listed = await git.must([
    "--literal-pathspecs",
    "ls-tree",
    "-z",
    commit,
    "--",
    path,
  ]);
  const match = /^(\d+) blob ([0-9a-f]+)\t/.exec(listed);
  return match ? { mode: match[1]!, oid: match[2]! } : undefined;
}

async function isAncestor(git: Git, older: string, newer: string) {
  return (
    (await git.call(["merge-base", "--is-ancestor", older, newer])).code === 0
  );
}

async function namesOnDisk(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

// The device that made the other side's text `oid`, else the one that last changed `path` there, from
// its commit message, else its author. The text is looked for first: the other side may have had it
// under another name, when this side moved the note.
async function deviceOf(
  git: Git,
  ours: string,
  incoming: string,
  path: string,
  oid: string,
) {
  for (const limit of [[`--find-object=${oid}`], ["--", path]]) {
    const { out } = await git.call([
      "--literal-pathspecs",
      "log",
      "-1",
      "--format=%s%x00%an",
      `${ours}..${incoming}`,
      ...limit,
    ]);
    if (!out.trim()) continue;
    const [subject = "", author = ""] = out.trim().split("\0");
    return /^Sync from (.+)$/.exec(subject)?.[1] ?? author;
  }
  return "";
}

// The storage contract's name for a second version: `<name> (from <device>).txt`, with ` 2`, ` 3`
// added when that name is taken, compared without regard to case and in the same Unicode form.
export function secondName(
  path: string,
  device: string,
  inUse: ReadonlySet<string>,
): string {
  const at = path.lastIndexOf("/") + 1;
  const stem = path.slice(at).replace(/\.txt$/i, "");
  const from =
    nameFromTitle(device, new Set())?.slice(0, -".txt".length) ??
    "another device";
  const taken = new Set([...inUse].map(comparable));
  let copy = `${path.slice(0, at)}${stem} (from ${from}).txt`;
  for (let n = 2; taken.has(comparable(copy)); n += 1) {
    copy = `${path.slice(0, at)}${stem} (from ${from}) ${n}.txt`;
  }
  return copy;
}

function comparable(path: string): string {
  return path.toLowerCase().normalize("NFC");
}

// Writes the notes that differ between `ours` and `target` into the folder, by git, and only finished
// files. Returns false, writing nothing, when one of them changed after this attempt's commit.
async function write(
  folder: string,
  git: Git,
  ours: string | undefined,
  target: string,
  apply = false,
): Promise<boolean> {
  const before = ours ? await notesIn(git, ours) : new Set<string>();
  let paths: string[];
  if (!ours) {
    paths = [...(await notesIn(git, target))];
  } else {
    const listed = await git.must([
      "diff-tree",
      "-r",
      "-z",
      "-M",
      "--name-status",
      ours,
      target,
    ]);
    const parts = listed.split("\0");
    paths = [];
    const gone: string[] = [];
    const added: string[] = [];
    for (let i = 0; i < parts.length - 1;) {
      const status = parts[i++]!;
      const count = /^[RC]/.test(status) ? 2 : 1;
      const named = parts.slice(i, i + count).filter((path) => kindOf(path));
      i += count;
      paths.push(...named);
      if (status === "D") gone.push(...named);
      if (status === "A") added.push(...named);
    }
    // Every removed note counts, except one that comes back in the same folder under a new name with
    // the same title: a note renamed and rewritten, which git sees as one removed and one added.
    const arrived = new Map<string, number>();
    if (gone.length > 0) {
      for (const path of added) {
        const key = await titleKey(git, target, path);
        if (key) arrived.set(key, (arrived.get(key) ?? 0) + 1);
      }
    }
    let removed = 0;
    for (const path of gone) {
      const key = arrived.size > 0 && (await titleKey(git, ours, path));
      const left = key ? (arrived.get(key) ?? 0) : 0;
      if (key && left > 0) arrived.set(key, left - 1);
      else removed += 1;
    }
    if (!apply && (removed > MANY_REMOVED || removed * 2 > before.size)) {
      throw new Stop(
        "many-removed",
        `The other side removes ${removed} of ${before.size} notes.`,
      );
    }
  }
  if (paths.length === 0) return true;
  const changed = await changedFiles(git);
  const after = await notesIn(git, target);
  // Notes that go away here; any of them changed since the commit stops the write below.
  const leaving = paths.filter((path) => before.has(path) && !after.has(path));
  // Old names that are the same file on this disk as a new name: a rename that changes only case,
  // made where case counts. Git would remove the file it has just written, so they leave the index only.
  const indexOnly: string[] = [];
  for (const path of paths) {
    const inTheWay = () =>
      new Stop(
        "other",
        `${path} cannot be written: a file of that name, in some case, is in the notes folder and is not a note sync can commit.`,
      );
    if (changed.has(path)) {
      // A note the next attempt will commit: begin again. Anything else would block every attempt:
      // a note over 1 MB, or a file git ignores.
      if (isNoteFile(path, await sizeOf(join(folder, path)))) return false;
      throw inTheWay();
    }
    if (before.has(path)) continue;
    // Git removes a file that is in the way of a folder the note needs.
    const folders = path.split("/").slice(0, -1);
    for (let n = 1; n <= folders.length; n += 1) {
      const lead = folders.slice(0, n).join("/");
      const found = await lstat(join(folder, lead)).catch(() => undefined);
      if (!found) break;
      if (found.isDirectory() || leaving.includes(lead)) continue;
      throw new Stop(
        "other",
        `${path} cannot be written: ${lead} is a file here and a folder on the other computer. Rename one of them, then run Notoak: Sync Now.`,
      );
    }
    if (!existsSync(join(folder, path))) continue;
    const old = await sameFile(folder, path, leaving);
    if (!old) throw inTheWay();
    indexOnly.push(old);
  }
  const restore = (list: string[], worktree: boolean) =>
    git.must(
      [
        "--literal-pathspecs",
        "restore",
        `--source=${target}`,
        "--staged",
        ...(worktree ? ["--worktree"] : []),
        "--pathspec-from-file=-",
        "--pathspec-file-nul",
      ],
      list.join("\0"),
    );
  if (indexOnly.length > 0) await restore(indexOnly, false);
  // ponytail: a note saved in the instant between this check and git's write is overwritten; the
  // extension (#29) saves nothing while a run is writing.
  await restore(
    paths.filter((path) => !indexOnly.includes(path)),
    true,
  );
  return true;
}

// The one of `paths` that is, on this disk, the same file as `path` under a name that differs in case.
async function sameFile(folder: string, path: string, paths: string[]) {
  const file = await lstat(join(folder, path));
  for (const other of paths) {
    if (comparable(other) !== comparable(path)) continue;
    const found = await lstat(join(folder, other)).catch(() => undefined);
    if (found && found.ino === file.ino && found.dev === file.dev) return other;
  }
  return undefined;
}

// A note's folder and shown title, or undefined for a note with no title.
async function titleKey(git: Git, commit: string, path: string) {
  const title = shownTitle(
    parse(await git.must(["cat-file", "blob", `${commit}:${path}`])),
  ).trim();
  return title
    ? `${path.slice(0, path.lastIndexOf("/") + 1)}\0${title}`
    : undefined;
}

async function notesIn(git: Git, commit: string): Promise<Set<string>> {
  const listed = await git.must(["ls-tree", "-r", "-z", "--name-only", commit]);
  return new Set(listed.split("\0").filter((path) => path && kindOf(path)));
}

// False when another computer pushed in between, so the run fetches again.
async function push(
  git: Git,
  branch: string,
  target: string,
): Promise<boolean> {
  const ref = `refs/heads/${branch}`;
  const pushed = await git.call([
    "push",
    "--no-recurse-submodules",
    "origin",
    `${ref}:${ref}`,
  ]);
  if (pushed.code !== 0) {
    if (/\[rejected\]|non-fast-forward|fetch first/i.test(pushed.err))
      return false;
    throw new Stop(meaningOf(pushed.err), pushed.err.trim());
  }
  await git.must(["update-ref", `refs/remotes/origin/${branch}`, target]);
  return true;
}

async function headOf(git: Git): Promise<string | undefined> {
  const head = await git.call(["rev-parse", "-q", "--verify", "HEAD"]);
  return head.code === 0 ? head.out.trim() : undefined;
}

function zero(oid: string): string {
  return "0".repeat(oid.length);
}

// The first run takes the repository's default branch; an empty repository gets `main`.
async function takeBranch(git: Git) {
  const listed = await git.must(["ls-remote", "--symref", "origin", "HEAD"]);
  const branch = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(listed)?.[1] ?? "main";
  await git.must(["config", "notoak.branch", branch]);
  const head = await git.call(["symbolic-ref", "-q", "HEAD"]);
  if (head.out.trim() === `refs/heads/${branch}`) return;
  if (await headOf(git)) await git.must(["branch", "-m", branch]);
  else await git.must(["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
}

async function checkState(folder: string, git: Git, branch: string) {
  const head = await git.call(["symbolic-ref", "-q", "HEAD"]);
  if (head.out.trim() !== `refs/heads/${branch}`) {
    const what =
      head.code === 0
        ? `Another branch than ${branch} is checked out.`
        : "The head is detached.";
    throw new Stop("not-notoak", what);
  }
  const busy = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
  ];
  if (busy.some((name) => existsSync(join(folder, ".git", name)))) {
    throw new Stop(
      "not-notoak",
      "A merge, rebase or cherry-pick is in progress.",
    );
  }
  if ((await git.call(["config", "remote.origin.url"])).code !== 0) {
    throw new Stop("not-notoak", "No repository address is set.");
  }
}

// Appends the attributes line to the repository's own attributes file when it is not its last line.
async function keepBytes(folder: string) {
  const path = join(folder, ".git", "info", "attributes");
  const now = await readFile(path, "utf8").catch(() => "");
  if (now.trimEnd().split("\n").at(-1)?.trim() === ATTRIBUTES) return;
  await mkdir(join(folder, ".git", "info"), { recursive: true });
  const gap = now && !now.endsWith("\n") ? "\n" : "";
  await appendFile(path, `${gap}${ATTRIBUTES}\n`);
}

// Without a name and e-mail git cannot commit. They are set for this repository only.
async function setIdentity(git: Git, device: string) {
  if ((await git.call(["config", "user.name"])).code !== 0) {
    await git.must(["config", "user.name", device]);
  }
  if ((await git.call(["config", "user.email"])).code !== 0) {
    const local = device.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "device";
    await git.must(["config", "user.email", `${local}@notoak.invalid`]);
  }
}

// ssh in batch mode fails at once where it would ask for a password or a passphrase. Another
// program (GIT_SSH, or plink in a setting) may not know the option and is used as it is.
async function sshInBatchMode(folder: string): Promise<NodeJS.ProcessEnv> {
  if (process.env.GIT_SSH) return {};
  const configured = (
    await runGit(folder, ["config", "core.sshCommand"])
  ).out.trim();
  const command = process.env.GIT_SSH_COMMAND || configured || "ssh";
  const [, quoted, plain] = /^\s*(?:"([^"]+)"|(\S+))/.exec(command) ?? [];
  const program = quoted ?? plain ?? "";
  if (!/(^|[/\\])ssh(\.exe)?$/i.test(program)) return {};
  return { GIT_SSH_COMMAND: `${command} -o BatchMode=yes` };
}

// One run at a time per folder: a lock file inside `.git`, taken over when it is older than two
// minutes and the process that made it is gone.
async function lock(
  gitDir: string,
): Promise<(() => Promise<void>) | undefined> {
  const path = join(gitDir, "notoak.lock");
  try {
    await writeFile(path, String(process.pid), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!(await stale(path))) return undefined;
    // ponytail: two windows taking over one stale lock in the same instant could both run.
    await writeFile(path, String(process.pid));
  }
  return () => rm(path, { force: true });
}

async function stale(path: string): Promise<boolean> {
  try {
    const [{ mtimeMs }, owner] = await Promise.all([
      stat(path),
      readFile(path, "utf8"),
    ]);
    return Date.now() - mtimeMs > LOCK_AGE && !alive(Number(owner));
  } catch {
    return true;
  }
}

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
