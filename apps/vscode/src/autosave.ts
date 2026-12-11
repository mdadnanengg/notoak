import { open, readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  Disposable,
  EndOfLine,
  Position,
  Range,
  TextEdit,
  window,
  workspace,
  WorkspaceEdit,
} from "vscode";
import type { TextDocument } from "vscode";

import { isNote, isNoteFile, missing, parse } from "./format";
import { NEW, tabsOf } from "./newnote";
import { kindAt } from "./notes";

const AFTER_TYPING = 1000;
// While a sync run may write notes, Notoak saves none (docs/16-sync-in-vscode.md).
let syncRun: () => Promise<void> | undefined = () => undefined;

export function holdSavesDuring(run: () => Promise<void> | undefined): void {
  syncRun = run;
}

// Notes saved without their final line ending, because the cursor was where it goes.
const unfinished = new Set<TextDocument>();

export function startAutosave(folder: () => string): Disposable {
  const timers = new Map<TextDocument, NodeJS.Timeout>();
  let active = window.activeTextEditor?.document;

  function stopTimer(document: TextDocument): void {
    clearTimeout(timers.get(document));
    timers.delete(document);
  }

  async function saveLeft(document: TextDocument): Promise<void> {
    stopTimer(document);
    if (!isNoteDocument(document, folder())) return;
    // The editor would open a closed tab again for a document that is edited.
    const isOpen = tabsOf(document.uri.fsPath).length > 0;
    if (unfinished.delete(document) && isOpen) await tidy(document);
    await save(document, folder());
  }

  return Disposable.from(
    workspace.onDidChangeTextDocument(({ document }) => {
      stopTimer(document);
      if (!document.isDirty || !isNoteDocument(document, folder())) return;
      const timer = setTimeout(() => save(document, folder()), AFTER_TYPING);
      timers.set(document, timer);
    }),
    window.onDidChangeActiveTextEditor((editor) => {
      if (active && active !== editor?.document) void saveLeft(active);
      active = editor?.document;
    }),
    workspace.onDidCloseTextDocument((document) => {
      stopTimer(document);
      unfinished.delete(document);
    }),
    workspace.onWillSaveTextDocument((event) => {
      if (!isNoteDocument(event.document, folder())) return;
      event.waitUntil(tidy(event.document));
    }),
    new Disposable(() => timers.forEach((timer) => clearTimeout(timer))),
  );
}

// A note or an archived note, in any note folder. A file that is too large is not one.
export function isNoteDocument(
  document: TextDocument,
  folder: string,
): boolean {
  const { uri } = document;
  if (uri.scheme !== "file" && uri.scheme !== NEW) return false;
  if (kindAt(folder, uri.fsPath) === undefined) return false;
  return isNoteFile(
    basename(uri.fsPath),
    Buffer.byteLength(document.getText()),
  );
}

// An empty document is never saved, so a note is not emptied by accident.
export async function save(
  document: TextDocument,
  folder: string,
): Promise<void> {
  for (let run = syncRun(); run; run = syncRun()) await run;
  if (document.isClosed || !document.isDirty) return;
  if (!isNote(parse(document.getText()))) return;
  if (await document.save()) return;
  // When the file can be written, it changed on disk and the editor is asking what to do.
  if (await canWrite(document.uri.fsPath)) return;
  void window.showErrorMessage(cannotSave(folder));
}

// A note that moved is not saved to its old place when its tab loses focus.
export function forget(document: TextDocument): void {
  unfinished.delete(document);
}

export function cannotSave(folder: string): string {
  return `Notoak could not save to ${folder}. Check that the folder exists and that you can write to it.`;
}

async function canWrite(path: string): Promise<boolean> {
  try {
    await (await open(path, "r+")).close();
    return true;
  } catch {
    return false;
  }
}

// Makes the document follow the write rule and keep its kind of line ending. The lines down to the
// cursor stay, and nothing is added where the cursor is, because that would push it down.
async function tidy(document: TextDocument): Promise<void> {
  const path = document.uri.fsPath;
  const before = await readFile(path, "utf8").catch(() => "");
  const typed = document.getText();
  if (document.isClosed || !isNote(parse(typed))) return;

  const ending = before.includes("\r\n") ? EndOfLine.CRLF : EndOfLine.LF;
  const active = window.activeTextEditor;
  const cursor =
    active?.document === document ? active.selection.end : new Position(0, 0);
  const { needsEmptyLine, lineCount } = missing(typed, cursor.line);
  const extra = lineCount - document.lineCount - (needsEmptyLine ? 1 : 0);
  const lastLine = document.lineCount - 1;
  const end = document.lineAt(lastLine).range.end;
  const tail = document.lineAt(lastLine + Math.min(extra, 0)).range.end;
  const isAtEnd = extra > 0 && cursor.isEqual(end);
  if (isAtEnd) unfinished.add(document);
  else unfinished.delete(document);

  const edits: TextEdit[] = [];
  if (document.eol !== ending) edits.push(TextEdit.setEndOfLine(ending));
  if (needsEmptyLine) edits.push(TextEdit.insert(new Position(1, 0), "\n"));
  if (extra > 0 && !isAtEnd) {
    edits.push(TextEdit.insert(end, "\n".repeat(extra)));
  }
  if (extra < 0) edits.push(TextEdit.delete(new Range(tail, end)));
  if (edits.length === 0) return;
  const edit = new WorkspaceEdit();
  edit.set(document.uri, edits);
  await workspace.applyEdit(edit);
}
