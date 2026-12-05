// The storage contract (packages/note-format/README.md) as plain functions.

export interface Note {
  title: string;
  text: string;
}

export interface NoteFile extends Note {
  name: string;
  modified: number;
}

const LARGEST = 1024 * 1024;
const BYTE_ORDER_MARK = "\ufeff";
const NAME = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})\.txt$/;

export function isNoteFile(name: string, size: number): boolean {
  return name.endsWith(".txt") && size <= LARGEST;
}

export function parse(fileText: string): Note {
  const start = fileText.startsWith(BYTE_ORDER_MARK) ? 1 : 0;
  const [title = "", ...rest] = toLf(fileText.slice(start)).split("\n");
  if (rest[0] === "") rest.shift();
  return { title, text: rest.join("\n").replace(/\n+$/, "") };
}

// `before` is the file being replaced: its kind of line ending is kept.
export function build(note: Note, before = ""): string {
  const text = toLf(note.text).replace(/\n+$/, "");
  const lines = `${toLf(note.title)}\n\n${text}\n`;
  return before.includes("\r\n") ? lines.replace(/\n/g, "\r\n") : lines;
}

function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

export function shownTitle({ title, text }: Note): string {
  if (title !== "") return title;
  return text.split("\n").find((line) => line !== "") ?? "";
}

export function isNote({ title, text }: Note): boolean {
  return title.trim() !== "" || text.trim() !== "";
}

export function sort<T extends NoteFile>(notes: T[]): T[] {
  return [...notes].sort((a, b) => {
    if (a.modified !== b.modified) return b.modified - a.modified;
    return a.name < b.name ? 1 : -1;
  });
}

export function search<T extends Note>(notes: T[], query: string): T[] {
  const wanted = comparable(query);
  return notes.filter(
    ({ title, text }) =>
      comparable(title).includes(wanted) || comparable(text).includes(wanted),
  );
}

function comparable(text: string): string {
  return text.toLowerCase().normalize("NFC");
}

// The name for a note made at `time`, in milliseconds, moved on past the names in use.
export function newName(time: number, inUse: ReadonlySet<string>): string {
  let free = time;
  while (inUse.has(nameAt(free))) free += 1;
  return nameAt(free);
}

function nameAt(time: number): string {
  const at = new Date(time);
  const day = [
    digits(at.getFullYear(), 4),
    digits(at.getMonth() + 1, 2),
    digits(at.getDate(), 2),
  ].join("");
  const clock = [at.getHours(), at.getMinutes(), at.getSeconds()]
    .map((part) => digits(part, 2))
    .join("");
  return `${day}-${clock}-${digits(at.getMilliseconds(), 3)}.txt`;
}

function digits(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

// The time a Notoak-style name stands for, or undefined for any other name.
export function timeOf(name: string): number | undefined {
  const match = NAME.exec(name);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, ms] = match.map(Number);
  return new Date(year!, month! - 1, day, hour, minute, second, ms).getTime();
}

// What text typed in an editor still needs to follow the write rule: an empty line under the title,
// and how many lines it must have, counting that one. No line down to `keptLine` is dropped.
export function missing(typed: string, keptLine: number) {
  const lines = toLf(typed).split("\n");
  const needsEmptyLine = lines.length > 1 && lines[1] !== "";
  const kept = keptLine + (needsEmptyLine && keptLine > 0 ? 1 : 0);
  const written = build(parse(typed)).split("\n").length;
  return { needsEmptyLine, lineCount: Math.max(written, kept + 1) };
}
