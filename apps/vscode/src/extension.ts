import { isAbsolute, join, relative, sep } from "node:path";
import {
  commands,
  Disposable,
  RelativePattern,
  StatusBarAlignment,
  TabInputText,
  Uri,
  window,
  workspace,
} from "vscode";
import type { ExtensionContext, Tab } from "vscode";

import {
  cannotSave,
  forget,
  holdSavesDuring,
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
  tabsWhere,
} from "./newnote";
import {
  archiveNote,
  folderFor,
  folderNameProblem,
  kindAt,
  listArchived,
  listNotes,
  makeFolder,
  moveNote,
  nameAfterTitle,
  newNotePath,
  parentOf,
  recentNotes,
  removeEmptyNotes,
  removeFolder,
  renameFolder,
  restoreNote,
  searchNotes,
} from "./notes";
import type { Listed } from "./notes";
import { closeIfGone, createSync } from "./syncui";
import { createList } from "./tree";

const NOT_ALLOWED = "That name cannot be used for a folder.";
const TAKEN = "A folder with that name is already there.";
const NOT_EMPTY =
  "Only an empty folder can be removed. Move or archive its notes first.";

export function activate(context: ExtensionContext): void {
  const recent = createList("notoak.recent");
  const notes = createList("notoak.notes", async (note, to) => {
    await moveTo(note, to);
    await refresh();
  });
  const archived = createList("notoak.archived");
  let loading: Promise<void> | undefined;
  let isStale = false;
  const item = window.createStatusBarItem(StatusBarAlignment.Left);
  item.command = "notoak.syncMenu";
  const sync = createSync(
    {
      status: (text) => {
        item.text = text ?? "";
        if (text) item.show();
        else item.hide();
      },
      message: (kind, text, ...buttons) =>
        kind === "info"
          ? window.showInformationMessage(text, ...buttons)
          : kind === "warning"
            ? window.showWarningMessage(text, ...buttons)
            : window.showErrorMessage(text, ...buttons),
      pick: (items) => window.showQuickPick(items),
      ask: (placeHolder, value, validateInput) =>
        window.showInputBox({ placeHolder, value, validateInput }),
    },
    context.globalState,
    folder,
    () =>
      workspace.getConfiguration("notoak").get("sync.deviceName", "").trim() ||
      undefined,
  );
  holdSavesDuring(sync.running);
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
      const loaded = await listNotes(from);
      const none = `No notes yet. Notes are kept in ${from}.`;
      recent.show(recentNotes(loaded.notes), none);
      notes.show(loaded.notes, none, loaded.folders);
      archived.show(await listArchived(from), "No archived notes.");
    }
    loading = undefined;
  }

  // Everything under the notes folder, `archive` too, but not inside a dot folder such as `.git`.
  function watch(): Disposable {
    const from = folder();
    const watcher = workspace.createFileSystemWatcher(
      new RelativePattern(Uri.file(from), "**"),
    );
    const isWatched = (uri: Uri) =>
      uri.scheme === "file" &&
      !relative(from, uri.fsPath)
        .split(sep)
        .slice(0, -1)
        .some((part) => part.startsWith("."));
    const onChange = (uri: Uri) => {
      if (!isWatched(uri)) return;
      // The report comes back here under the address of the new note's tab.
      reportChange(uri);
      sync.soon();
      void refresh();
    };
    return Disposable.from(
      watcher,
      watcher.onDidCreate(onChange),
      watcher.onDidChange(onChange),
      watcher.onDidDelete((uri) => {
        if (!isWatched(uri)) return;
        sync.soon();
        void refresh();
        // A note that a sync run renamed, moved or removed, the same as letGo for one moved here.
        const isThis = (path: string) => path === uri.fsPath;
        // The open documents of the note, from a file: tab or a new note's tab.
        const documents = () =>
          workspace.textDocuments.filter((open) => isThis(open.uri.fsPath));
        void closeIfGone(uri.fsPath, sync.running(), documents, () =>
          window.tabGroups.close(tabsWhere(isThis)),
        );
      }),
    );
  }

  // Each command ends by drawing the lists again, also when it did nothing.
  function command(name: string, run: (row?: unknown) => Promise<unknown>) {
    return commands.registerCommand(name, async (row?: unknown) => {
      await run(row);
      await refresh();
    });
  }

  context.subscriptions.push(
    recent.view,
    notes.view,
    archived.view,
    registerNewNotes(folder),
    startAutosave(folder),
    new Disposable(() => watchers.dispose()),
    // Some folders raise no file-change events.
    recent.view.onDidChangeVisibility(refresh),
    notes.view.onDidChangeVisibility(refresh),
    archived.view.onDidChangeVisibility(refresh),
    window.onDidChangeWindowState(refresh),
    window.onDidChangeWindowState(({ focused }) => focused && sync.now()),
    // A row leads to the tab of a new note as long as that is open.
    window.tabGroups.onDidChangeTabs(async ({ opened, closed }) => {
      if ([...opened, ...closed].some(isNewTab)) {
        recent.draw();
        notes.draw();
      }
      // No file is renamed while a sync run may write; it is named on its next close.
      if (!sync.running() && (await nameClosed(closed))) await refresh();
    }),
    workspace.onDidSaveTextDocument(async (saved) => {
      if (!isNoteDocument(saved, folder())) return;
      sync.soon();
      await refresh();
    }),
    workspace.onDidChangeConfiguration(async (change) => {
      if (!change.affectsConfiguration("notoak.folder")) return;
      watchers.dispose();
      watchers = watch();
      sync.start();
      await refresh();
    }),
    commands.registerCommand("notoak.new", () => newNote("")),
    commands.registerCommand("notoak.search", search),
    commands.registerCommand("notoak.refresh", refresh),
    commands.registerCommand("notoak.setUpSync", sync.setUp),
    commands.registerCommand("notoak.syncNow", sync.syncNow),
    commands.registerCommand("notoak.turnOffSync", sync.turnOff),
    commands.registerCommand("notoak.syncMenu", sync.menu),
    item,
    new Disposable(sync.dispose),
    command("notoak.newInFolder", (at) => newNote(folderIn(at))),
    command("notoak.newFolder", (at) => newFolder(folderIn(at))),
    command("notoak.renameFolder", (at) => rename(folderIn(at))),
    command("notoak.removeFolder", (at) => remove(folderIn(at))),
    command("notoak.move", async (note) => {
      const moved = (note as Listed | undefined) ?? activeNote();
      if (moved) await moveTo(moved, await pickFolder());
    }),
    command("notoak.archive", async (note) => {
      if (note) await letGo(note as Listed, archiveNote, "Note archived");
    }),
    command("notoak.restore", async (note) => {
      if (note) await letGo(note as Listed, restoreNote, "Note restored");
    }),
  );
  sync.start();
  void refresh();
}

function folder(): string {
  return folderFor(workspace.getConfiguration("notoak").get("folder", ""));
}

// A folder row gives its path; the title bar and the command list give nothing: the top folder.
function folderIn(row: unknown): string {
  return typeof row === "string" ? row : "";
}

async function newNote(at: string): Promise<void> {
  await openNew(await newNotePath(folder(), at));
}

async function search(): Promise<void> {
  const { notes } = await listNotes(folder());
  const box = window.createQuickPick<{ label: string; note: Listed }>();
  // The editor's own matching knows no Unicode forms, so it is given only what matches, in order.
  // Its sorting is turned off by a switch outside its official API; where that is refused, the
  // editor's own order stays.
  try {
    Object.assign(box, { sortByLabel: false });
  } catch {
    // Search still works.
  }
  const plain = (text: string) => text.replaceAll("$(", "\\$(");
  function show(query: string): void {
    box.items = searchNotes(notes, query).map(({ note, line }) => ({
      label: plain(note.shownTitle),
      description: note.folder === "" ? undefined : plain(note.folder),
      detail: line === undefined ? undefined : plain(line),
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

// Names the files of the notes whose last tab closed after their titles, by the contract's "named
// once" rule. A note with unsaved typing is left for the next close. Gives whether a file was renamed.
async function nameClosed(closed: readonly Tab[]): Promise<boolean> {
  const from = folder();
  let isRenamed = false;
  for (const { input } of closed) {
    if (!(input instanceof TabInputText)) continue;
    const path = input.uri.fsPath;
    if (kindAt(from, path) !== "note" || tabsOf(path).length > 0) continue;
    const isTyped = workspace.textDocuments.some(
      (open) => open.uri.fsPath === path && open.isDirty,
    );
    if (!isTyped && (await nameAfterTitle(path))) isRenamed = true;
  }
  return isRenamed;
}

// The note in the active tab, for Move to Folder… from the command list.
function activeNote(): Listed | undefined {
  const document = window.activeTextEditor?.document;
  const from = folder();
  if (!document || !isNoteDocument(document, from)) return undefined;
  const path = document.uri.fsPath;
  if (kindAt(from, path) !== "note") return undefined;
  const id = relative(from, path).split(sep).join("/");
  return {
    id,
    path,
    folder: parentOf(id),
    shownTitle: "",
    title: "",
    text: "",
  };
}

// Gives the chosen folder, or undefined when the box is closed.
async function pickFolder(): Promise<string | undefined> {
  const { folders } = await listNotes(folder());
  const chosen = await window.showQuickPick(
    [
      { label: "Notes (top folder)", folder: "" },
      ...folders
        .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
        .map((at) => ({ label: at, folder: at })),
    ],
    { placeHolder: "Move to folder" },
  );
  return chosen?.folder;
}

async function moveTo(note: Listed, to: string | undefined): Promise<void> {
  if (to === undefined || to === note.folder) return;
  await letGo(note, (from, id) => moveNote(from, id, to), "Note moved");
}

// Moves a note's file. An open note is saved first, and its tab is closed afterwards.
async function letGo(
  note: Listed,
  move: (folder: string, id: string) => Promise<boolean>,
  done: string,
): Promise<void> {
  const { fsPath } = Uri.file(note.path);
  const isThis = (path: string) => path === fsPath;
  if (!(await saveFirst(isThis))) return;
  try {
    if (!(await move(folder(), note.id))) return;
  } catch {
    void window.showErrorMessage(cannotSave(folder()));
    return;
  }
  // Typing in a tab left open would make the old file again.
  await window.tabGroups.close(tabsWhere(isThis));
  void window.showInformationMessage(done);
}

// Saves the open notes whose paths `isMoved` picks. When one keeps unsaved typing, it is shown and
// nothing may move.
async function saveFirst(isMoved: (path: string) => boolean): Promise<boolean> {
  const from = folder();
  for (const open of workspace.textDocuments) {
    const { uri } = open;
    if (uri.scheme !== "file" && uri.scheme !== NEW) continue;
    if (!isMoved(uri.fsPath)) continue;
    await save(open, from);
    if (open.isDirty) {
      await window.showTextDocument(open);
      return false;
    }
    forget(open);
  }
  return true;
}

async function newFolder(at: string): Promise<void> {
  const name = await askName(at);
  if (!name) return;
  try {
    await makeFolder(folder(), at, name);
  } catch {
    void window.showErrorMessage(cannotSave(folder()));
  }
}

async function rename(path: string): Promise<void> {
  if (path === "") return;
  const own = path.slice(path.lastIndexOf("/") + 1);
  const name = await askName(parentOf(path), own);
  if (!name || name === own) return;
  const inside = join(folder(), path);
  const isInside = (open: string) => {
    const from = relative(inside, open);
    return from !== "" && !isAbsolute(from) && !/^\.\.([\\/]|$)/.test(from);
  };
  if (!(await saveFirst(isInside))) return;
  try {
    await renameFolder(folder(), path, name);
  } catch {
    void window.showErrorMessage(cannotSave(folder()));
    return;
  }
  await window.tabGroups.close(tabsWhere(isInside));
}

async function remove(path: string): Promise<void> {
  if (path === "") return;
  try {
    await removeFolder(folder(), path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    const isFull = code === "ENOTEMPTY" || code === "EEXIST";
    void window.showErrorMessage(isFull ? NOT_EMPTY : cannotSave(folder()));
  }
}

// Asks for a folder name inside `at`. Gives undefined when the box is closed or left empty.
async function askName(at: string, own?: string): Promise<string | undefined> {
  const name = await window.showInputBox({
    value: own,
    placeHolder: "Folder name",
    validateInput: async (typed) => {
      if (typed.trim() === "") return undefined;
      const problem = await folderNameProblem(folder(), at, typed.trim(), own);
      if (problem === "not allowed") return NOT_ALLOWED;
      return problem === "taken" ? TAKEN : undefined;
    },
  });
  return name?.trim() || undefined;
}
