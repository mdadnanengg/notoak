import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import {
  Disposable,
  EventEmitter,
  FileChangeType,
  FileSystemError,
  FileType,
  Range,
  TabInputText,
  Uri,
  window,
  workspace,
} from "vscode";
import type { FileChangeEvent, FileSystemProvider, Tab } from "vscode";

import { timeOf } from "./format";
import { kindAt, writeNewNote } from "./notes";

// The tab of a new note has an address of this kind. The editor reads and writes it through the
// functions below, so the note needs no file until it is saved.
export const NEW = "notoak";
// The empty lines of the write rule, so that none has to be added where the cursor is.
const EMPTY = Buffer.from("\n\n\n");

const changed = new EventEmitter<FileChangeEvent[]>();
let folder = () => "";

const files: FileSystemProvider = {
  onDidChangeFile: changed.event,
  watch: () => new Disposable(() => undefined),

  async stat({ fsPath }) {
    refuseOutside(fsPath);
    try {
      const file = await stat(fsPath);
      return {
        type: file.isDirectory() ? FileType.Directory : FileType.File,
        ctime: file.birthtimeMs,
        mtime: file.mtimeMs,
        size: file.size,
      };
    } catch (error) {
      if (!isNotThereYet(fsPath, error)) throw asEditorError(error);
      return { type: FileType.File, ctime: 0, mtime: 0, size: EMPTY.length };
    }
  },

  async readFile({ fsPath }) {
    refuseOutside(fsPath);
    try {
      return await readFile(fsPath);
    } catch (error) {
      if (!isNotThereYet(fsPath, error)) throw asEditorError(error);
      return EMPTY;
    }
  },

  async writeFile({ fsPath }, content) {
    refuseOutside(fsPath);
    try {
      await writeNewNote(fsPath, content);
    } catch (error) {
      throw asEditorError(error);
    }
  },

  readDirectory: () => [],
  createDirectory: refuse,
  delete: refuse,
  rename: refuse,
};

export function registerNewNotes(notesFolder: () => string): Disposable {
  folder = notesFolder;
  return workspace.registerFileSystemProvider(NEW, files);
}

export async function openNew(path: string): Promise<void> {
  const uri = Uri.file(path).with({ scheme: NEW });
  await window.showTextDocument(uri, { selection: new Range(0, 0, 0, 0) });
}

// Tells the editor that the file of a new note's tab changed on disk.
export function reportChange({ fsPath }: Uri): void {
  const uri = Uri.file(fsPath).with({ scheme: NEW });
  changed.fire([{ type: FileChangeType.Changed, uri }]);
}

// A new note that is still open in its tab is shown there, and not in a second one.
export function addressOf(path: string): Uri {
  const file = Uri.file(path);
  return tabsOf(path).some(isNewTab) ? file.with({ scheme: NEW }) : file;
}

export function isNewTab({ input }: Tab): boolean {
  return input instanceof TabInputText && input.uri.scheme === NEW;
}

export function tabsOf(path: string): Tab[] {
  const { fsPath } = Uri.file(path);
  return tabsWhere((open) => open === fsPath);
}

// The text tabs whose file path `isWanted` picks.
export function tabsWhere(isWanted: (fsPath: string) => boolean): Tab[] {
  return window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      ({ input }) =>
        input instanceof TabInputText && isWanted(input.uri.fsPath),
    );
}

function isNotThereYet(path: string, error: unknown): boolean {
  return codeOf(error) === "ENOENT" && timeOf(basename(path)) !== undefined;
}

function asEditorError(error: unknown): unknown {
  const code = codeOf(error);
  if (code === "ENOENT") return FileSystemError.FileNotFound();
  if (code === "EACCES" || code === "EPERM") {
    return FileSystemError.NoPermissions();
  }
  return error;
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

// Notoak opens such an address only for a note in a note folder. A note begun before the folder
// setting changed stays reachable while its tab is open, so its text can still be saved where it was
// begun.
function refuseOutside(path: string): void {
  if (kindAt(folder(), path) === "note") return;
  const isBegun = timeOf(basename(path)) !== undefined;
  if (!isBegun || !tabsOf(path).some(isNewTab)) refuse();
}

function refuse(): never {
  throw FileSystemError.NoPermissions();
}
