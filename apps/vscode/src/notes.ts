import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

import {
  isNote,
  isNoteFile,
  newName,
  parse,
  search,
  shownTitle,
  sort,
  timeOf,
} from "./format";
import type { NoteFile } from "./format";

export interface Listed {
  id: string;
  path: string;
  shownTitle: string;
  title: string;
  text: string;
}

const ONE_MINUTE = 60_000;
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

export async function listNotes(folder: string): Promise<Listed[]> {
  const files = await Promise.all(
    (await namesIn(folder)).map((name) => read(folder, name)),
  );
  const notes = files.filter((file) => file !== undefined).filter(isNote);
  return sort(notes).map((note) => ({
    id: note.name,
    path: join(folder, note.name),
    shownTitle: shownTitle(note),
    title: note.title,
    text: note.text,
  }));
}

export function listArchived(folder: string): Promise<Listed[]> {
  return listNotes(archiveOf(folder));
}

export function searchNotes(notes: Listed[], query: string): Listed[] {
  return search(notes, query);
}

// No file is made until the note is saved, so the names given out are remembered.
export async function newNotePath(folder: string): Promise<string> {
  const inUse = new Set([...(await namesIn(folder)), ...handedOut]);
  const name = newName(Date.now(), inUse);
  handedOut.add(name);
  return join(folder, name);
}

// Whether `path` is a file directly inside the notes folder.
export function isInFolder(folder: string, path: string): boolean {
  const inside = relative(folder, path);
  return inside !== "" && inside !== ".." && !inside.includes(sep);
}

// Writes what a new note's tab saves. A file is made only for a note, so an empty note is never
// created; a file that is there already is written as any other.
export async function writeNewNote(
  folder: string,
  path: string,
  content: Uint8Array,
): Promise<void> {
  const isEmpty = !isNote(parse(Buffer.from(content).toString("utf8")));
  if (isEmpty && !(await isThere(path))) return;
  await mkdir(folder, { recursive: true });
  await writeFile(path, content);
}

export function archiveNote(folder: string, id: string): Promise<void> {
  return move(id, folder, archiveOf(folder));
}

export function restoreNote(folder: string, id: string): Promise<void> {
  return move(id, archiveOf(folder), folder);
}

// The only code that removes a file.
export async function removeEmptyNotes(folder: string): Promise<void> {
  for (const name of await namesIn(folder)) {
    if (timeOf(name) === undefined) continue;
    try {
      const path = join(folder, name);
      const file = await lstat(path);
      const isOld = Date.now() - file.mtimeMs > ONE_MINUTE;
      if (file.isFile() && file.size === 0 && isOld) await unlink(path);
    } catch {
      // A file that cannot be removed is left for the next time.
    }
  }
}

// A rename replaces a file of the same name without asking, and only the file system knows which
// names are the same to it.
async function move(id: string, from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  const inUse = new Set<string>();
  let name = id;
  while (await isThere(join(to, name))) {
    inUse.add(name);
    name = newName(timeOf(id) ?? Date.now(), inUse);
  }
  await rename(join(from, id), join(to, name));
}

async function read(
  folder: string,
  name: string,
): Promise<NoteFile | undefined> {
  try {
    const path = join(folder, name);
    const file = await stat(path);
    if (!file.isFile() || !isNoteFile(name, file.size)) return undefined;
    const fileText = await readFile(path, "utf8");
    return { ...parse(fileText), name, modified: file.mtimeMs };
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
