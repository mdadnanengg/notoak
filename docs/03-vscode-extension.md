# Notoak part 3: VS Code extension (activity-bar icon, Notes and Archived Notes lists)

> **Version 0.1.** This document specifies Notoak 0.1 and is kept as it was. Version 0.2 is specified in [10-tracker.md](10-tracker.md) and the documents after it.

**Issue:** [#4](https://github.com/mdadnanengg/notoak/issues/4) · **Priority:** medium · **Blocked by:** #3 · **Tracker:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Wave 3:** was to start after a week of daily use of the Claude Code panel. The owner started it on 2026-12-01, after one day of use.

## Summary

The same notes in VS Code and Cursor: Notoak's own icon in the activity bar, a Notes list and an Archived Notes list in the side bar, and each note opening as a plain text file in an editor tab. Everything is built from the editor's own parts.

## Scope

- `apps/vscode/`: the extension.
- `tests/conformance.test.ts`: extended to run the extension's format module too.

## Current behavior

After #3 notes can be written in Claude Code only. In an editor they are just text files in a folder.

## Expected behavior

Decisions in the tracker that apply: VS Code interface, Protecting notes, Removing a note, Restoring a note, First use, First version, Saving, Changed elsewhere, No network at run time, the Technology table, and the storage contract.

Step 0: the findings of one day of use are what [#11](https://github.com/mdadnanengg/notoak/issues/11) changed: a button that is always in sight, and Edit and Archive in sight on every note. The activity-bar icon and the row actions already give the extension both, so nothing here changed. A finding that changes the storage contract is raised on #1 first.

### What the platform allows

Checked against the official VS Code extension documentation.

| Fact | Consequence |
|---|---|
| An extension adds its own container to the activity bar through `contributes.viewsContainers`, with an icon that should be 24 by 24, one colour, and preferably an SVG | `media/notoak.svg` |
| Views are contributed through `contributes.views`; buttons go in `view/title` (group `navigation`) and on rows in `view/item/context` (group `inline`) | The title-bar buttons and row actions |
| Since VS Code 1.74 an extension starts by itself when one of its views opens | No start-up cost in a window where Notoak is not used; `engines` is at least 1.74; it is 1.86 |
| An extension of kind `ui` always runs on the user's own machine | `"extensionKind": ["ui"]`, so a remote session still reads the local notes folder |
| A new document can be opened with a file path it will be saved to, before any file exists. Tried in VS Code 1.148: closing it untouched asks whether to save it, the first save replaces its tab and loses what is typed in that instant, saving it after its tab lost focus brings the tab back, and in a remote window it is saved on the other computer | Not used |
| An extension can give the editor its own file provider for one kind of address | A new note's tab has such an address, so New Note creates no file until text is typed, and the first save is an ordinary save |
| A folder outside the workspace is watched by passing its location in a relative pattern | Changes from the Claude Code panel and other programs refresh the lists |
| A setting can have machine scope, which is not synced between computers | `notoak.folder` |

### Files added

```
apps/vscode/
├── package.json          manifest: view container, two views, three commands and two row actions, one setting, extensionKind
├── tsconfig.json
├── esbuild.mjs           one bundle
├── .vscodeignore
├── media/notoak.svg
├── src/
│   ├── extension.ts      start-up: registers the views, commands and setting
│   ├── format.ts         the storage contract as plain functions; no `vscode`, no `fs`
│   ├── notes.ts          file operations with Node's `fs/promises`
│   ├── tree.ts           the two lists
│   ├── newnote.ts        the file provider behind a new note's tab
│   └── autosave.ts       saves an open note after typing stops
└── test/notes.test.ts
tests/conformance.test.ts   also runs format.ts
```

### Storage

`src/format.ts` holds the same plain functions as the mod's `hooks/notes.ts`, written separately, and one more: what text typed in an editor still needs to follow the write rule. `src/notes.ts` does the file work:

| Function | Does |
|---|---|
| `listNotes(folder)` | Applies the contract to the folder; returns id, shown title, text, newest first. Skips a file it cannot read |
| `listArchived(folder)` | The same for the `archive` folder |
| `newNotePath(folder)` | A free file name for a new note, by the name rule in the contract |
| `archiveNote(folder, id)` | Moves the file into `archive`, moving the name on by a millisecond if one is there |
| `restoreNote(folder, id)` | Moves it back, by the same rule |
| `removeEmptyNotes(folder)` | The cleanup in the contract: zero-length, Notoak-style name, unchanged for more than one minute. Nothing else |
| `searchNotes(notes, query)` | The search rule in the contract |

- **Folder:** the setting `notoak.folder`; when empty, `Notoak` under the home folder, created when the first note is saved. A setting that is not a full path is taken from the home folder.
- **Refresh:** on a file-change event for `*.txt` in the folder and its `archive`, and also whenever the view becomes visible, the window regains focus, or Refresh is used, because some folders raise no events.

### Interface

**Activity bar and side bar**

- A view container named **Notoak** in the activity bar, with the icon `media/notoak.svg`.
- Two views in it: **Notes** and **Archived Notes**. Each row shows a note's shown title and the editor's standard note icon.
- **Notes** title bar: New Note, Search Notes, Refresh. Row action: Archive.
- **Archived Notes** row action: Restore.
- With no notes, the Notes list shows "No notes yet. Notes are kept in <folder>." With nothing archived, the other shows "No archived notes."

**Commands**

| Command | Does |
|---|---|
| Notoak: New Note | Opens a new, empty note in an editor tab with the cursor on line 1. No file exists until text is typed and saved, so an empty note is never created |
| Notoak: Search Notes | Opens the editor's quick-pick box listing every note; typing narrows it by title and text; choosing one opens it. The notes are matched by the contract's search rule, because the box's own matching knows no Unicode forms |
| Notoak: Refresh | Reloads both lists |

The extension ships with no keyboard shortcut. Shift+Alt+N is unused in a clean VS Code on Windows, but could not be shown to be unused everywhere and types a character on macOS. The README says how to set one.

**Opening and saving**

- Selecting a row opens that note's file in an editor tab, or shows the first tab of a new note as long as that is open.
- A new note's first tab is read and written through `src/newnote.ts`. It starts with the empty lines of the write rule and the cursor on line 1. It is not a plain file to the editor, so *Reveal in File Explorer* is missing on it until the note is opened from the list. Saving that tab makes no file while it holds no note, so an empty note saved by hand leaves nothing behind; a file that is there already is written as from any other tab. It reaches only files directly inside the notes folder; any other path is refused with the editor's own error. The one exception is a note begun before the folder setting changed: while its tab is open, saving it by hand writes it in the folder it was begun in, and closing the tab asks to save as usual. Autosave leaves it alone, because it acts only on the notes folder.
- `src/autosave.ts` saves a note's document about one second after typing stops, and when its tab loses focus. It acts only on documents inside the notes folder, and not on one larger than 1 MB, which the contract ignores.
- Every save makes the document follow the write rule: it adds the empty line under the title and the final line ending and drops empty lines at the end. Lines down to the cursor stay, and nothing is added where the cursor is, because that would push the cursor down; a final line ending left out for that reason is added when the tab loses focus, unless that is because it was closed.
- A file keeps Windows line endings if it contained any. The editor keeps a byte-order mark a file already had, and an extension cannot change that; a new note never gets one.
- A document that is empty is not saved by the extension, so a note is never emptied by accident.
- A note that changed on disk while it has unsaved typing is handled by the editor, which asks before overwriting.

**Archive and restore**

- **Archive** saves the note first if it has unsaved typing, moves the file, and shows "Note archived".
- **Restore** moves it back and shows "Note restored".
- Both close the note's tab, because typing in it would make the old file again. When the note could not be saved first, nothing is moved and its tab is shown.
- Neither asks a question, because both can be undone.

**Failure**

A save or move that fails shows the "cannot save" message as an editor notification and changes nothing. A save the editor stopped because the file changed on disk is its own question and shows no message of Notoak's.

### Design

The layout, words and states are those in the tracker, which follows the Notepad example in VS Code's design guidelines for view containers.

- **Activity-bar icon:** one SVG, a single colour on a transparent background, drawn on a 24-pixel grid so the editor can tint it for every theme and state. No text in it.
- **Row icon and all button icons:** the editor's built-in icons. Notoak ships no other image in this part.
- Everything is reachable by keyboard, because every part is the editor's own.

## Testing

| What | How |
|---|---|
| The format module against the shared sample notes | `tests/conformance.test.ts` now runs both `apps/claude-code/hooks/notes.ts` and `apps/vscode/src/format.ts` against the same fixtures and requires the same results |
| The file operations | `apps/vscode/test/notes.test.ts`, run by Vitest in a temporary folder: two names asked for in the same millisecond differ; archive and restore keep the file's bytes; archiving onto an existing name keeps both files; cleanup removes a zero-length Notoak-named file older than a minute and leaves a fresh one, a differently named one and any file with text; what typed text still needs to follow the write rule |
| Types, lint and bundle | `npm run check` in `apps/vscode`: typecheck and build; the root `npm run check` adds format, lint and all Vitest tests |
| By hand, in VS Code and in Cursor | Every acceptance criterion marked *(by hand)* below |

## Acceptance criteria

- [ ] `npm run check` passes at the repository root and in `apps/vscode`.
- [ ] The conformance test passes for both format modules with identical results.
- [ ] `src/format.ts` imports nothing from `vscode` or `fs`; the packaged extension has no dependency at run time.
- [ ] *(by hand)* Notoak's icon shows in the activity bar in a light, a dark and a high-contrast theme, and selecting it shows the two lists.
- [ ] *(by hand)* New Note opens a tab with the cursor on line 1 and creates no file until text is typed; closing that tab untouched leaves the folder unchanged.
- [ ] *(by hand)* Typing a note and waiting two seconds leaves a file whose bytes follow the write rule, and the note appears at the top of the list with its shown title.
- [ ] *(by hand)* Typing and then, within one second, each of these in turn leaves the typed text in a file or restored on reopening: switching to another tab; closing the note's tab; hiding the side bar; reloading the window; quitting and reopening the editor.
- [ ] *(by hand)* With a note open and unsaved, changing its file in another program leads to the editor asking, and neither version is lost.
- [ ] Archive moves the file into `archive` with the same bytes and the note moves to the other list; Restore reverses it.
- [ ] *(by hand)* A note archived in the Claude Code panel appears under Archived Notes, and its zero-length original is removed once it is more than a minute old.
- [ ] *(by hand)* Search Notes finds a note by a word that is only in its text, in a different letter case.
- [ ] *(by hand)* With the folder made read-only, saving shows the "cannot save" message and the text is still in the editor.
- [ ] *(by hand)* In a remote session (a container or SSH), notes are read from the local machine.
- [ ] *(by hand)* Installed in Cursor from the packaged file, the icon shows, and a note can be created, archived and restored.
- [ ] *(by hand)* A window in which Notoak was never opened shows the extension as not started.
- [ ] *(by hand)* The editor's developer tools show no network request from the extension.
- [ ] Every string the extension shows, and the setting's description, are in "Words on screen" in the tracker.
- [ ] Questions 5 to 11 in the tracker are answered in a comment on this issue.
- [ ] The README's *VS Code* section says how to run it from the repository.
- [ ] The tracker's "no private information" criterion holds for this change.

## Out of scope

- A custom page, a quick box in the side bar, or cards showing note text.
- Lists that continue on Enter.
- Deleting for good, pinning, formatting.
- VS Code for the Web.
- The store listing, icon and licence copy (#5); publishing (#6).
- Settings beyond the folder.
