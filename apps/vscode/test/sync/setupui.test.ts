// Set Up Sync and Turn Off Sync against real git: bare repositories in a temporary folder as the
// host, reached by https:// addresses that the tests' own git settings send to those folders. gh is
// a stub; no real host is ever reached. docs/16-sync-in-vscode.md, "Testing".

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

import { createSync, type Ui } from "../../src/syncui";
import { folder, git, host, notes, put, root } from "./helper";

vi.setConfig({ testTimeout: 60_000 });

const gh = vi.hoisted(() => [] as string[][]);

vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  const execFile = (
    file: string,
    args: string[],
    options: object,
    done: (error: unknown, out: string, err: string) => void,
  ) => {
    if (file !== "gh")
      return real.execFile(file, args, options as never, done as never);
    gh.push(args);
    const out =
      args[1] === "create"
        ? `https://github.com/me/${args.at(-1)}\n`
        : args[1] === "view"
          ? "PRIVATE\n"
          : "";
    void Promise.resolve().then(() => done(null, out, ""));
    return {};
  };
  return { ...real, execFile };
});

const CONNECT = "Connect a repository by its address";
const settings = join(root, "settings");
// Nothing may reach github.com: any address there goes to a folder that does not exist, unless a
// test sends it to one of its hosts.
execFileSync("git", [
  "config",
  "--file",
  settings,
  `url.${join(root, "nowhere").replaceAll("\\", "/")}/.insteadOf`,
  "https://github.com/",
]);

// A bare repository as the host, and the https:// address that reaches it.
let hosts = 0;
function hostAt(address = `https://example.invalid/notes-${++hosts}.git`) {
  const path = host();
  execFileSync("git", [
    "config",
    "--file",
    settings,
    `url.${path.replaceAll("\\", "/")}.insteadOf`,
    address,
  ]);
  return { path, address };
}

function fakeUi(...answers: string[]) {
  const shown: string[] = [];
  const status: (string | undefined)[] = [];
  const asked: string[] = [];
  const ui: Ui = {
    status: (text) => void status.push(text),
    message: async (_kind, text, ...buttons) => {
      shown.push(text);
      return buttons.length > 0 ? answers.shift() : undefined;
    },
    pick: async () => {
      asked.push("pick");
      return answers.shift();
    },
    ask: async (placeholder) => {
      asked.push(placeholder);
      return answers.shift();
    },
  };
  return { ui, shown, status, asked, answers };
}

function store() {
  const kept = new Map<string, unknown>();
  return {
    get: (key: string) => kept.get(key),
    update: async (key: string, value: unknown) => void kept.set(key, value),
  };
}

// Runs Set Up Sync on `path` with these answers, and waits for the run it starts.
async function setUp(path: string, ...answers: string[]) {
  const shown = fakeUi(...answers);
  const sync = createSync(
    shown.ui,
    store(),
    () => path,
    () => "Desk",
  );
  await sync.setUp();
  await sync.running();
  return { sync, ...shown };
}

test("an empty repository: the folder's notes are pushed, and sync is on", async () => {
  const { path: hostPath, address } = hostAt();
  const desk = folder("desk");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  const { sync, shown, status } = await setUp(
    desk,
    CONNECT,
    address,
    "Continue",
  );
  expect(shown).toEqual([
    "Notoak cannot check whether this repository is private. Your notes will be uploaded to it.",
    `Sync is on. Your notes sync with ${address}.`,
  ]);
  expect(status.at(-1)).toBe("Notoak: synced");
  expect(git(hostPath, "show", "main:a.txt")).toBe("A\n\nfrom desk");
  sync.dispose();
});

test("a repository that holds notes: both folders end with every note of both", async () => {
  const { address } = hostAt();
  const desk = folder("desk");
  const laptop = folder("laptop");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  put(laptop, "b.txt", "B\n\nfrom laptop\n");
  put(laptop, "work/c.txt", "C\n\nalso from laptop\n");
  const one = await setUp(desk, CONNECT, address, "Continue");
  const two = await setUp(laptop, CONNECT, address, "Continue");
  expect(two.status.at(-1)).toBe("Notoak: synced");
  await one.sync.now();
  expect(Object.keys(notes(desk)).sort()).toEqual([
    "a.txt",
    "b.txt",
    "work/c.txt",
  ]);
  expect(notes(laptop)).toEqual(notes(desk));
  one.sync.dispose();
  two.sync.dispose();
});

test("a repository that holds other files is refused, and the next setup asks again", async () => {
  const { path: hostPath, address } = hostAt();
  const other = folder("other");
  git(other, "init", "-q", "--initial-branch=main");
  put(other, "build.js", "console.log(1);\n");
  git(other, "add", "build.js");
  git(other, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
  git(other, "push", "-q", hostPath, "main");
  const before = git(hostPath, "rev-parse", "main");
  const desk = folder("desk");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  const kept = store();
  const { ui, shown, status } = fakeUi(CONNECT, address, "Continue");
  const sync = createSync(
    ui,
    kept,
    () => desk,
    () => "Desk",
  );
  await sync.setUp();
  await sync.running();
  expect(shown.at(-1)).toBe(
    "That repository holds files that are not notes. Choose an empty repository or one that holds only notes.",
  );
  expect(status.at(-1)).toBeUndefined();
  expect(git(hostPath, "rev-parse", "main")).toBe(before);
  expect(Object.keys(notes(desk))).toEqual(["a.txt"]);
  const again = fakeUi();
  await createSync(
    again.ui,
    kept,
    () => desk,
    () => "Desk",
  ).setUp();
  expect(again.asked).toEqual(["pick"]);
  sync.dispose();
});

// A new install, or a second computer, before its first note is saved.
test("a notes folder that does not exist yet is made, and sync is on", async () => {
  const { address } = hostAt();
  const desk = folder("desk");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  const one = await setUp(desk, CONNECT, address, "Continue");
  const laptop = join(root, "laptop-not-made", "Notoak");
  const two = await setUp(laptop, CONNECT, address, "Continue");
  expect(two.status.at(-1)).toBe("Notoak: synced");
  expect(notes(laptop)).toEqual({ "a.txt": "A\n\nfrom desk\n" });
  one.sync.dispose();
  two.sync.dispose();
});

test("a notes folder inside another repository is refused before anything is asked", async () => {
  const outer = folder("outer");
  git(outer, "init", "-q");
  const inside = join(outer, "notes");
  mkdirSync(inside);
  put(inside, "a.txt", "A\n\nx\n");
  const { shown, asked } = await setUp(
    inside,
    CONNECT,
    "https://example.invalid/x.git",
  );
  expect(shown).toEqual([
    "The notes folder is inside another Git repository. Choose a notes folder of its own, then set up sync.",
  ]);
  expect(asked).toEqual([]);
  expect(existsSync(join(inside, ".git"))).toBe(false);
});

test("a notes folder that is already a repository of its own is refused before anything is asked, and left as it was", async () => {
  const name = "own-notes";
  const { path: hostPath } = hostAt(`https://github.com/me/${name}`);
  const own = folder("own");
  git(own, "init", "-q", "--initial-branch=work");
  put(own, "a.txt", "A\n\nmine\n");
  put(own, "build.js", "console.log(1);\n");
  git(own, "add", "a.txt", "build.js");
  git(own, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
  git(own, "remote", "add", "origin", "https://example.invalid/mine.git");
  gh.length = 0;
  const { shown, asked } = await setUp(
    own,
    "Create a private GitHub repository",
    name,
  );
  expect(shown).toEqual([
    "The notes folder is already a Git repository of its own. Choose a notes folder that is not, then set up sync.",
  ]);
  expect(asked).toEqual([]);
  expect(gh).toEqual([]);
  expect(git(own, "symbolic-ref", "HEAD")).toBe("refs/heads/work");
  expect(git(own, "config", "remote.origin.url")).toBe(
    "https://example.invalid/mine.git",
  );
  expect(git(hostPath, "for-each-ref")).toBe("");
});

test("create makes a private repository with gh, and the notes reach it", async () => {
  const name = "my-notes";
  const { path: hostPath } = hostAt(`https://github.com/me/${name}`);
  const desk = folder("desk");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  gh.length = 0;
  const { sync, status } = await setUp(
    desk,
    "Create a private GitHub repository",
    name,
  );
  expect(gh).toContainEqual(["repo", "create", "--private", "--", name]);
  expect(gh.flat()).not.toContain("--public");
  expect(status.at(-1)).toBe("Notoak: synced");
  expect(git(hostPath, "show", "main:a.txt")).toBe("A\n\nfrom desk");
  sync.dispose();
});

test("Turn Off Sync leaves .git, the repository and every note unchanged; setup turns it on again without the address", async () => {
  const { path: hostPath, address } = hostAt();
  const desk = folder("desk");
  put(desk, "a.txt", "A\n\nfrom desk\n");
  const kept = store();
  const first = fakeUi(CONNECT, address, "Continue");
  const sync = createSync(
    first.ui,
    kept,
    () => desk,
    () => "Desk",
  );
  await sync.setUp();
  await sync.running();
  const gitFiles = () => readdirSync(join(desk, ".git"), { recursive: true });
  const before = {
    notes: notes(desk),
    git: gitFiles(),
    head: git(desk, "rev-parse", "HEAD"),
    host: git(hostPath, "rev-parse", "main"),
  };
  await sync.turnOff();
  put(desk, "b.txt", "B\n\nwritten while off\n");
  sync.soon();
  await sync.now();
  expect(sync.running()).toBeUndefined();
  expect({
    notes: notes(desk),
    git: gitFiles(),
    head: git(desk, "rev-parse", "HEAD"),
    host: git(hostPath, "rev-parse", "main"),
  }).toEqual({
    ...before,
    notes: { ...before.notes, "b.txt": "B\n\nwritten while off\n" },
  });

  const second = fakeUi("Continue");
  const again = createSync(
    second.ui,
    kept,
    () => desk,
    () => "Desk",
  );
  await again.setUp();
  await again.running();
  expect(second.asked).toEqual([]);
  expect(second.shown.at(-1)).toBe(
    `Sync is on. Your notes sync with ${address}.`,
  );
  expect(git(hostPath, "show", "main:b.txt")).toBe("B\n\nwritten while off");
  again.dispose();
});
