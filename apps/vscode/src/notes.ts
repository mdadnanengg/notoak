import {
  link,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";

import {
  isNote,
  isNoteFile,
  kindOf,
  nameFromTitle,
  newName,
  parse,
  search,
  shownTitle,
  sort,
  timeOf,
} from "./format";
import type { NoteFile } from "./format";

// `id` is the note's path inside the notes folder, or inside `archive` for an archived note, with
// `/` between the parts. `folder` is the part before the file name, empty in the top folder.
export interface Listed {
  id: string;
  path: string;
  folder: string;
  shownTitle: string;
  title: string;
  text: string;
}

const ONE_MINUTE = 60_000;
const RECENT = 10;
const handedOut = new Set<string>();

// A setting that is not a full path is taken from the home folder.
export function folderFor(setting: string): string {
  const wanted = setting.trim();
  if (/^([a-z]:)?[\\/]/i.test(wanted)) return wanted;
  return join(homedir(), wanted.replace(/^~[\\/]?/, "") || "Notoak");
}

export function archiveOf(folder: string): string {
  return join(folder, "archive");
}

// The notes of every note folder, newest first, and every note folder, also the empty ones.
export async function listNotes(
  folder: string,
): Promise<{ notes: Listed[]; folders: string[] }> {
  const { files, folders } = await walk(folder);
  return { notes: await readAll(folder, files), folders };
}

export async function listArchived(folder: string): Promise<Listed[]> {
  const archive = archiveOf(folder);
  return readAll(archive, (await walk(archive)).files);
}

// The notes that match, best first: the shown title starts with the query, the shown title holds it,
// then only the text holds it, with the first such line cut to 100 characters. Each group keeps the
// order of the list, newest first.
export function searchNotes(
  notes: Listed[],
  query: string,
): { note: Listed; line?: string }[] {
  const wanted = comparable(query);
  const starts: { note: Listed }[] = [];
  const holds: { note: Listed }[] = [];
  const inText: { note: Listed; line?: string }[] = [];
  for (const note of search(notes, query)) {
    const title = comparable(note.shownTitle);
    if (title.startsWith(wanted)) starts.push({ note });
    else if (title.includes(wanted)) holds.push({ note });
    else {
      const line = note.text
        .split("\n")
        .find((typed) => comparable(typed).includes(wanted));
      // Counted in characters, so a character made of two UTF-16 units is never cut in half.
      const cut = line && [...line.trim()].slice(0, 100).join("");
      inText.push({ note, line: cut });
    }
  }
  return [...starts, ...holds, ...inText];
}

export function recentNotes(notes: Listed[]): Listed[] {
  return notes.slice(0, RECENT);
}

// No file is made until the note is saved, so the names given out are remembered.
export async function newNotePath(folder: string, at = ""): Promise<string> {
  const inside = join(folder, at);
  const inUse = new Set([...(await namesIn(inside)), ...handedOut]);
  const name = newName(Date.now(), inUse);
  handedOut.add(name);
  return join(inside, name);
}

// What a full path is to the notes folder: a note, an archived note or neither.
export function kindAt(folder: string, path: string) {
  const inside = relative(folder, path);
  return isAbsolute(inside) ? undefined : kindOf(inside);
}

// Writes what a new note's tab saves. A file is made only for a note, so an empty note is never
// created; a file that is there already is written as any other.
export async function writeNewNote(
  path: string,
  content: Uint8Array,
): Promise<void> {
  const isEmpty = !isNote(parse(Buffer.from(content).toString("utf8")));
  if (isEmpty && !(await isThere(path))) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

export function archiveNote(folder: string, id: string): Promise<boolean> {
  return move(join(folder, id), dirname(join(archiveOf(folder), id)));
}

// The folder is made again if it is gone.
export function restoreNote(folder: string, id: string): Promise<boolean> {
  return move(join(archiveOf(folder), id), dirname(join(folder, id)));
}

// `to` is a note folder as listed, empty for the top folder. Gives false when the note is in it.
export function moveNote(
  folder: string,
  id: string,
  to: string,
): Promise<boolean> {
  return move(join(folder, id), join(folder, to));
}

// Why `name` cannot be given to a folder inside `at`: it breaks the contract's naming rule, or
// something there has that name already. `own` is the present name of a folder being renamed.
export async function folderNameProblem(
  folder: string,
  at: string,
  name: string,
  own?: string,
): Promise<"not allowed" | "taken" | undefined> {
  const isArchive = at === "" && name.toLowerCase() === "archive";
  if (isArchive || nameFromTitle(name, new Set()) !== `${name}.txt`) {
    return "not allowed";
  }
  const taken = (await namesIn(join(folder, at))).map(comparable);
  const isOwn = own !== undefined && comparable(own) === comparable(name);
  return !isOwn && taken.includes(comparable(name)) ? "taken" : undefined;
}

export async function makeFolder(
  folder: string,
  at: string,
  name: string,
): Promise<void> {
  await mkdir(join(folder, at, name));
}

export async function renameFolder(
  folder: string,
  path: string,
  name: string,
): Promise<void> {
  await rename(join(folder, path), join(folder, path, "..", name));
}

// The call fails on a folder that holds anything, so no file is ever removed with it.
export async function removeFolder(
  folder: string,
  path: string,
): Promise<void> {
  await rmdir(join(folder, path));
}

// Removes zero-length files, whatever their names. One of the two places that remove a file; a
// renamed note's old name is also removed, once its new name holds the same file.
export async function removeEmptyNotes(folder: string): Promise<void> {
  const roots = [folder, archiveOf(folder)];
  for (const root of roots) {
    for (const file of (await walk(root)).files) {
      if (!file.endsWith(".txt")) continue;
      try {
        const path = join(root, file);
        const found = await lstat(path);
        const isOld = Date.now() - found.mtimeMs > ONE_MINUTE;
        if (found.isFile() && found.size === 0 && isOld) await unlink(path);
      } catch {
        // A file that cannot be removed is left for the next time.
      }
    }
  }
}

// The contract's "named once" rule: a note's file with a date name gets the name of its shown title.
// Gives the new path, or undefined when the file keeps its name, also when anything fails, which
// leaves the file as it was. The only place that renames a note in its own folder.
export async function nameAfterTitle(
  path: string,
): Promise<string | undefined> {
  if (timeOf(basename(path)) === undefined) return undefined;
  try {
    const file = await lstat(path);
    if (!file.isFile() || !isNoteFile(basename(path), file.size)) return;
    const note = parse(await readFile(path, "utf8"));
    const name = isNote(note) && nameFromTitle(shownTitle(note), new Set());
    return name ? await renameFree(path, dirname(path), name) : undefined;
  } catch {
    return undefined;
  }
}

async function move(from: string, to: string): Promise<boolean> {
  if (relative(dirname(from), to) === "") return false;
  await mkdir(to, { recursive: true });
  await renameFree(from, to, basename(from));
  return true;
}

// One rename at a time in this window, so two started together never pick the same free name.
let renames: Promise<unknown> = Promise.resolve();

function renameFree(from: string, to: string, name: string): Promise<string> {
  const renamed = renames.then(() => renameOnce(from, to, name));
  renames = renamed.catch(() => undefined);
  return renamed;
}

// A taken name moves on by the contract's rule. A name counts as taken when the contract or the
// file system says so.
async function renameOnce(
  from: string,
  to: string,
  name: string,
): Promise<string> {
  const taken = new Set((await readdir(to)).map(comparable));
  for (let n = 0; ; n += 1) {
    const free = n === 0 ? name : nth(name, n);
    if (taken.has(comparable(free))) continue;
    if (await moveUnlessTaken(from, join(to, free))) return join(to, free);
  }
}

// A rename replaces a file of the same name without asking, also one another window has just made.
// A link refuses a taken name, so the file gets its new name before it loses the old one. A disk
// without links gets a rename after a last check. Gives false when the name is taken.
async function moveUnlessTaken(from: string, path: string): Promise<boolean> {
  try {
    await link(from, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    if (await isThere(path)) return false;
    await rename(from, path);
    return true;
  }
  try {
    await unlink(from);
  } catch (error) {
    // Gone already, so the new name is the file's only one and stays. Otherwise the new name is
    // taken back; if that fails too, both names hold the same file and nothing is lost.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    await unlink(path).catch(() => undefined);
    throw error;
  }
  return true;
}

// The name tried after `name` is taken `n` times: a date name moves on one millisecond, any other
// gets " 2", " 3" before the extension.
function nth(name: string, n: number): string {
  const time = timeOf(name);
  if (time !== undefined) return newName(time + n, new Set());
  return `${name.slice(0, -".txt".length)} ${n + 1}.txt`;
}

// The folder part of a path with `/` between the parts, empty for the top folder.
export function parentOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
}

function comparable(name: string): string {
  return name.toLowerCase().normalize("NFC");
}

// The files and note folders under `root`, as paths with `/` between the parts. Dot folders and an
// `archive` folder at the top are not looked into; a folder that cannot be read is skipped.
async function walk(
  root: string,
  at = "",
): Promise<{ files: string[]; folders: string[] }> {
  const found = { files: [] as string[], folders: [] as string[] };
  const entries = await readdir(join(root, at), { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    const path = at === "" ? entry.name : `${at}/${entry.name}`;
    if (!entry.isDirectory()) found.files.push(path);
    else if (!entry.name.startsWith(".") && path.toLowerCase() !== "archive") {
      const inner = await walk(root, path);
      found.folders.push(path, ...inner.folders);
      found.files.push(...inner.files);
    }
  }
  return found;
}

async function readAll(root: string, files: string[]): Promise<Listed[]> {
  const read = await Promise.all(files.map((file) => readNote(root, file)));
  const notes = read.filter((note) => note !== undefined).filter(isNote);
  return sort(notes).map(({ id, title, text }) => ({
    id,
    path: join(root, id),
    folder: parentOf(id),
    shownTitle: shownTitle({ title, text }),
    title,
    text,
  }));
}

async function readNote(
  root: string,
  id: string,
): Promise<(NoteFile & { id: string }) | undefined> {
  try {
    const path = join(root, id);
    const name = basename(path);
    const file = await stat(path);
    if (!file.isFile() || !isNoteFile(name, file.size)) return undefined;
    const fileText = await readFile(path, "utf8");
    return { ...parse(fileText), id, name, modified: file.mtimeMs };
  } catch {
    return undefined;
  }
}

async function namesIn(folder: string): Promise<string[]> {
  return readdir(folder).catch(() => []);
}

async function isThere(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
