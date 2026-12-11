import {
  DataTransferItem,
  EventEmitter,
  ThemeIcon,
  TreeItem,
  TreeItemCollapsibleState,
  window,
} from "vscode";
import type { DataTransfer, TreeDragAndDropController } from "vscode";

import { addressOf } from "./newnote";
import { parentOf } from "./notes";
import type { Listed } from "./notes";
import { fromDevice } from "./syncui";

// A row is a note, or a note folder given by its path with `/` between the parts.
type Row = Listed | string;

// One list in the side bar. `show` draws the notes, or the message when there are none. Given the
// folders, the list is a tree; without them it is flat and each note shows its folder.
export function createList(
  viewId: string,
  onDrop?: (note: Listed, folder: string) => Promise<void>,
) {
  const changed = new EventEmitter<void>();
  const type = `application/vnd.code.tree.${viewId.toLowerCase()}`;
  let notes: Listed[] = [];
  let folders: string[] | undefined;

  function getChildren(parent?: Row): Row[] {
    if (typeof parent === "object") return [];
    if (!folders) return notes;
    const at = parent ?? "";
    const inside = folders
      .filter((folder) => parentOf(folder) === at)
      .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
    return [...inside, ...notes.filter((note) => note.folder === at)];
  }

  // Only one note is moved at a time; a folder is not moved.
  const dragAndDropController: TreeDragAndDropController<Row> = {
    dragMimeTypes: [type],
    dropMimeTypes: [type],
    handleDrag(rows: readonly Row[], transfer: DataTransfer) {
      const [row] = rows;
      if (rows.length === 1 && typeof row === "object") {
        transfer.set(type, new DataTransferItem(rows));
      }
    },
    async handleDrop(target: Row | undefined, transfer: DataTransfer) {
      const rows = (transfer.get(type)?.value ?? []) as Row[];
      const [note] = rows;
      const folder = typeof target === "object" ? target.folder : target;
      if (rows.length !== 1 || typeof note !== "object" || !onDrop) return;
      await onDrop(note, folder ?? "");
    },
  };

  const view = window.createTreeView(viewId, {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getChildren,
      getTreeItem: (shown: Row) =>
        typeof shown === "object" ? noteRow(shown, !folders) : folderRow(shown),
    },
    dragAndDropController: onDrop ? dragAndDropController : undefined,
  });
  function show(
    loaded: Listed[],
    whenNone: string,
    loadedFolders?: string[],
  ): void {
    notes = loaded;
    folders = loadedFolders;
    view.message = notes.length === 0 ? whenNone : undefined;
    changed.fire();
  }
  return { view, show, draw: () => changed.fire() };
}

function noteRow(note: Listed, showsFolder: boolean): TreeItem {
  const item = new TreeItem(note.shownTitle);
  item.id = note.id;
  item.iconPath = new ThemeIcon("note");
  item.contextValue = "note";
  // A second version kept by sync says which computer it came from.
  const from = fromDevice(note.path);
  const parts = [showsFolder ? note.folder : "", from ? `from ${from}` : ""];
  item.description = parts.filter(Boolean).join(" · ") || undefined;
  item.command = {
    title: note.shownTitle,
    command: "vscode.open",
    arguments: [addressOf(note.path)],
  };
  return item;
}

function folderRow(folder: string): TreeItem {
  const name = folder.slice(folder.lastIndexOf("/") + 1);
  const item = new TreeItem(name, TreeItemCollapsibleState.Collapsed);
  item.id = folder;
  item.iconPath = ThemeIcon.Folder;
  item.contextValue = "folder";
  return item;
}
