import {
  commands,
  Disposable,
  RelativePattern,
  Uri,
  window,
  workspace,
} from "vscode";
import type { ExtensionContext, TextDocument } from "vscode";

import {
  cannotSave,
  forget,
  isNoteDocument,
  save,
  startAutosave,
} from "./autosave";
import {
  addressOf,
  isNewTab,
  NEW,
  openNew,
  registerNewNotes,
  reportChange,
  tabsOf,
} from "./newnote";
import {
  archiveNote,
  archiveOf,
  folderFor,
  listArchived,
  listNotes,
  newNotePath,
  removeEmptyNotes,
  restoreNote,
  searchNotes,
} from "./notes";
import type { Listed } from "./notes";
import { createList } from "./tree";

export function activate(context: ExtensionContext): void {
  const notes = createList("notoak.notes");
  const archived = createList("notoak.archived");
  let loading: Promise<void> | undefined;
  let isStale = false;
  let watchers = watch();

  // One load at a time; a request made meanwhile loads once more.
  function refresh(): Promise<void> {
    isStale = true;
    loading ??= load();
    return loading;
  }

  async function load(): Promise<void> {
    while (isStale) {
      isStale = false;
      const from = folder();
      await removeEmptyNotes(from);
      notes.show(
        await listNotes(from),
        `No notes yet. Notes are kept in ${from}.`,
      );
      archived.show(await listArchived(from), "No archived notes.");
    }
    loading = undefined;
  }

  function watch(): Disposable {
    const parts = [folder(), archiveOf(folder())].flatMap((path) => {
      const watcher = workspace.createFileSystemWatcher(
        new RelativePattern(Uri.file(path), "*.txt"),
      );
      const onChange = (uri: Uri) => {
        // The report comes back here under the address of the new note's tab.
        if (uri.scheme !== "file") return;
        reportChange(uri);
        void refresh();
      };
      return [
        watcher,
        watcher.onDidCreate(onChange),
        watcher.onDidChange(onChange),
        watcher.onDidDelete(refresh),
      ];
    });
    return Disposable.from(...parts);
  }

  context.subscriptions.push(
    notes.view,
    archived.view,
    registerNewNotes(folder),
    startAutosave(folder),
    new Disposable(() => watchers.dispose()),
    // Some folders raise no file-change events.
    notes.view.onDidChangeVisibility(refresh),
    archived.view.onDidChangeVisibility(refresh),
    window.onDidChangeWindowState(refresh),
    // A row leads to the tab of a new note as long as that is open.
    window.tabGroups.onDidChangeTabs(({ opened, closed }) => {
      if ([...opened, ...closed].some(isNewTab)) notes.draw();
    }),
    workspace.onDidSaveTextDocument(async (saved) => {
      if (isNoteDocument(saved, folder())) await refresh();
    }),
    workspace.onDidChangeConfiguration(async (change) => {
      if (!change.affectsConfiguration("notoak.folder")) return;
      watchers.dispose();
      watchers = watch();
      await refresh();
    }),
    commands.registerCommand("notoak.new", newNote),
    commands.registerCommand("notoak.search", search),
    commands.registerCommand("notoak.refresh", refresh),
    commands.registerCommand("notoak.archive", async (note?: Listed) => {
      if (note) await moveNote(note, archiveNote, "Note archived");
      await refresh();
    }),
    commands.registerCommand("notoak.restore", async (note?: Listed) => {
      if (note) await moveNote(note, restoreNote, "Note restored");
      await refresh();
    }),
  );
  void refresh();
}

function folder(): string {
  return folderFor(workspace.getConfiguration("notoak").get("folder", ""));
}

async function newNote(): Promise<void> {
  await openNew(await newNotePath(folder()));
}

async function search(): Promise<void> {
  const notes = await listNotes(folder());
  const box = window.createQuickPick<{ label: string; note: Listed }>();
  // The editor's own matching knows no Unicode forms, so it is given only what matches.
  function show(query: string): void {
    box.items = searchNotes(notes, query).map((note) => ({
      label: note.shownTitle.replaceAll("$(", "\\$("),
      alwaysShow: true,
      note,
    }));
  }
  box.placeholder = "Search notes";
  box.onDidChangeValue(show);
  box.onDidAccept(async () => {
    const [chosen] = box.selectedItems;
    box.hide();
    if (chosen) await window.showTextDocument(addressOf(chosen.note.path));
  });
  box.onDidHide(() => box.dispose());
  show("");
  box.show();
}

async function moveNote(
  note: Listed,
  move: (folder: string, id: string) => Promise<void>,
  done: string,
): Promise<void> {
  const from = folder();
  const { fsPath } = Uri.file(note.path);
  const isThis = ({ uri }: TextDocument) =>
    uri.fsPath === fsPath && (uri.scheme === "file" || uri.scheme === NEW);
  for (const open of workspace.textDocuments.filter(isThis)) {
    await save(open, from);
    if (open.isDirty) {
      await window.showTextDocument(open);
      return;
    }
    forget(open);
  }
  try {
    await move(from, note.id);
  } catch {
    void window.showErrorMessage(cannotSave(from));
    return;
  }
  // Typing in a tab left open would make the old file again.
  await window.tabGroups.close(tabsOf(note.path));
  void window.showInformationMessage(done);
}
