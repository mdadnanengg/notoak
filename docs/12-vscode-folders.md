# Notoak 0.2 part 2: VS Code folders in the side bar

**Issue:** [#25](https://github.com/mdadnanengg/notoak/issues/25) · **Priority:** medium · **Blocked by:** #24 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 2:** starts when #24 is merged. Runs beside #26 and #28.

## Summary

Notes can be kept in folders. The Notes list becomes a tree, a note can be moved between folders, and an archived note goes back to the folder it came from.

## Current behavior

- The Notes list is flat: `getChildren` returns notes only at the top (`apps/vscode/src/tree.ts:13`).
- Only files directly inside the notes folder are read (`apps/vscode/src/notes.ts:48-60`, `147-149`), and `isInFolder` accepts direct children only (`apps/vscode/src/notes.ts:79-82`).
- The folder watchers look at `*.txt` in the notes folder and in `archive` only (`apps/vscode/src/extension.ts:69-73`).
- Archive and restore move a file between the notes folder and `archive`, both flat (`apps/vscode/src/notes.ts:96-102`, `121-130`).

## Expected behavior

Follows the storage contract, version 2.

- **Notes** shows, inside each folder, folders first by name, then notes, most recently changed first. Folders open and close like any tree.
- **New Folder** makes a real folder on disk at once: from the list's title bar in the top folder, from a folder's row inside that folder.
- **New Note** on a folder's row starts a note in that folder. The title-bar button still uses the top folder.
- **Moving a note:** drag its row onto a folder, or onto the empty part of the list for the top folder; or choose Move to Folder… and pick from a quick-pick list of all folders. An open note is saved first and its tab is closed, as Archive does today (`apps/vscode/src/extension.ts:159-185`). If the target holds a file of the same name, the moved file gets the next free name by the contract's rule.
- **Rename Folder** renames the folder on disk. It is refused while a note inside has unsaved typing.
- **Remove Folder** works only on a folder that holds nothing, and uses the call that fails on a folder with content. Notoak never removes a folder that has anything in it.
- **Archive** keeps the folder path inside `archive`. **Restore** returns the note to that folder and makes it again if it is gone.
- **Archived Notes** stays flat; a note that came from a folder shows the folder to the right.
- Autosave, the new note's first tab, and the file watchers work in every note folder. Dot folders and `archive` are never shown as folders.
- The cleanup of zero-length files follows the contract's version 2 rule: every note folder and `archive`, whatever the file's name (`apps/vscode/src/notes.ts:105-117` skips other names today).
- A folder that cannot be read is skipped; the rest still loads.

## Scope

- `apps/vscode/src/notes.ts`, `tree.ts`, `extension.ts`, `newnote.ts`, `autosave.ts`, `apps/vscode/package.json` (commands and menus), `apps/vscode/test/notes.test.ts`.
- The tree's own drag-and-drop support; no custom page.
- The part's document in `docs/`.

## Design

```
 v NOTES                       + [F] search r
     > [F] work
     v [F] ideas                     + [F] ...
         [=] App names               archive
     [=] Standup points              archive
 v ARCHIVED NOTES
     [=] Old ideas                   restore
     [=] Last sprint          work   restore
```

| Where | Words |
|---|---|
| Commands | Notoak: New Folder · Notoak: Move to Folder… |
| A folder's row | New Note · New Folder · Rename Folder · Remove Folder |
| A note's row, added | Move to Folder… |
| Name box, empty | Folder name |
| Move list, empty | Move to folder |
| The top folder in the move list | Notes (top folder) |
| After a move | Note moved |
| Name not allowed | That name cannot be used for a folder. |
| Name taken | A folder with that name is already there. |
| Folder not empty | Only an empty folder can be removed. Move or archive its notes first. |
| Cannot move, rename or make | The version 0.1 "Cannot save" message |

States: no folders; folders with and without notes; an empty folder; a folder removed outside VS Code while open; a move onto the folder the note is already in (nothing happens).

Keyboard: every action is a command or a row's menu entry, so all of it works without a mouse.

## Testing

- `apps/vscode/test/notes.test.ts`, in a temporary folder: list a tree; make, rename and remove folders; move with and without a name clash; archive from two levels deep and restore after the folder was removed; a dot folder and `archive` are not listed.
- Run with at most two workers.
- By hand in VS Code: drag and drop, the row menus, and question 2 of the tracker.

## Acceptance criteria

- [ ] A note in a sub-folder, at any depth, is listed, opens, autosaves and can be archived.
- [ ] A new note started on a folder's row is saved in that folder.
- [ ] Moving a note by drag and by command both end with the file in the target folder and nowhere else.
- [ ] A move onto a taken name keeps both files.
- [ ] Restore returns an archived note to its folder and makes the folder again if needed.
- [ ] Remove Folder on a folder with any content changes nothing and shows the message.
- [ ] `.git`, other dot folders and `archive` never appear in the Notes list.
- [ ] A flat notes folder from version 0.1 looks and behaves as before.
- [ ] Every string shown is in the Design table or in the version 0.1 words.
- [ ] Tracker question 2 is answered in a comment on this issue.

## As built

Choices made while building, where the text above leaves room:

- Dropping a note on another note's row moves it into that note's folder.
- New Note and New Folder are on a folder's row as buttons and in its menu, so they can be reached from the keyboard; Rename Folder and Remove Folder are in the menu.
- Notoak: Move to Folder… in the command list moves the note in the active tab.
- Rename Folder saves the notes inside first, as Archive does; it stops, and shows the note, only when one still has unsaved typing after that.
- A folder name is refused when the file-name rule would change it in any way, so a name is never changed without the person seeing it. `archive` is refused at the top only.
- A move to a folder that was removed outside VS Code makes the folder again, as Restore does.
- The folder watcher covers everything under the notes folder except what is inside a dot folder, so folders made or removed outside VS Code also refresh the list.

## Out of scope

- Moving a folder, and moving several notes at once.
- Folders in the Claude Code panel (#26).
- Search, the Recent list and file names (#27).
