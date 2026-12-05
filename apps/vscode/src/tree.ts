import { EventEmitter, ThemeIcon, TreeItem, window } from "vscode";

import { addressOf } from "./newnote";
import type { Listed } from "./notes";

// One list in the side bar. `show` draws the notes, or the message when there are none.
export function createList(viewId: string) {
  const changed = new EventEmitter<void>();
  let notes: Listed[] = [];
  const view = window.createTreeView(viewId, {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getChildren: (parent?: Listed) => (parent ? [] : notes),
      getTreeItem: row,
    },
  });
  function show(loaded: Listed[], whenNone: string): void {
    notes = loaded;
    view.message = notes.length === 0 ? whenNone : undefined;
    changed.fire();
  }
  return { view, show, draw: () => changed.fire() };
}

function row(note: Listed): TreeItem {
  const item = new TreeItem(note.shownTitle);
  item.id = note.id;
  item.iconPath = new ThemeIcon("note");
  item.command = {
    title: note.shownTitle,
    command: "vscode.open",
    arguments: [addressOf(note.path)],
  };
  return item;
}
