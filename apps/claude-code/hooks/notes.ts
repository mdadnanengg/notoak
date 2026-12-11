// The storage contract (packages/note-format/README.md) as plain functions.

export type Note = { title: string; text: string };
export type NoteFile = Note & { name: string; modified: number };

const MAX_BYTES = 1024 * 1024;
const NAME = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-(\d{3})\.txt$/;

export function isNoteFile(name: string, size: number): boolean {
  return name.endsWith(".txt") && size <= MAX_BYTES;
}

// Whether a path relative to the notes folder, with either separator, is a note, an archived note
// or neither (undefined). An archived note sits in `archive` at the path it had as a note.
export function kindOf(path: string): "note" | "archived" | undefined {
  const parts = path.split(/[\\/]/);
  const folders = parts.slice(0, -1).map((folder) => folder.toLowerCase());
  if (!parts.at(-1)?.endsWith(".txt")) return undefined;
  if (folders.some((folder) => folder.startsWith("."))) return undefined;
  if (folders[0] !== "archive") return "note";
  return folders[1] === "archive" ? undefined : "archived";
}

export function parse(fileText: string): Note {
  const hasMark = fileText.charCodeAt(0) === 0xfeff;
  const lines = toLf(hasMark ? fileText.slice(1) : fileText).split("\n");
  const title = lines.shift() ?? "";
  if (lines[0] === "") lines.shift();
  while (lines.at(-1) === "") lines.pop();
  return { title, text: lines.join("\n") };
}

// `before` is the file being replaced: its kind of line ending is kept.
export function build(note: Note, before = ""): string {
  const ending = before.includes("\r\n") ? "\r\n" : "\n";
  const text = toLf(note.text).replace(/\n+$/, "");
  return `${toLf(note.title)}\n\n${text}\n`.replaceAll("\n", ending);
}

function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

export function shownTitle(note: Note): string {
  return (
    note.title || (note.text.split("\n").find((line) => line !== "") ?? "")
  );
}

export function isNote(note: Note): boolean {
  return (note.title + note.text).trim() !== "";
}

export function sameNote(a: Note, b: Note): boolean {
  return a.title === b.title && a.text === b.text;
}

export function sort<T extends NoteFile>(notes: T[]): T[] {
  return [...notes].sort(
    (a, b) => b.modified - a.modified || (a.name < b.name ? 1 : -1),
  );
}

export function search<T extends Note>(notes: T[], wanted: string): T[] {
  return notes.filter(
    (note) => has(note.title, wanted) || has(note.text, wanted),
  );
}

function has(text: string, wanted: string): boolean {
  return text
    .toLowerCase()
    .normalize("NFC")
    .includes(wanted.toLowerCase().normalize("NFC"));
}

// The name for a note made at `time`, in milliseconds, moved on past the names in use.
export function newName(time: number, inUse: ReadonlySet<string>): string {
  const name = nameAt(new Date(time));
  return inUse.has(name) ? newName(time + 1, inUse) : name;
}

function nameAt(time: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${String(time.getFullYear()).padStart(4, "0")}${two(time.getMonth() + 1)}${two(time.getDate())}`;
  const clock = `${two(time.getHours())}${two(time.getMinutes())}${two(time.getSeconds())}`;
  return `${day}-${clock}-${String(time.getMilliseconds()).padStart(3, "0")}.txt`;
}

// The time a Notoak-style name stands for, or undefined for any other name.
export function timeOf(name: string): number | undefined {
  const parts = NAME.exec(name)?.slice(1).map(Number);
  if (!parts) return undefined;
  const [year = 0, month = 0, day = 0, h = 0, min = 0, s = 0, ms = 0] = parts;
  return new Date(year, month - 1, day, h, min, s, ms).getTime();
}
