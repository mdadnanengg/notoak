# Notoak 0.2 part 4: VS Code ranked search, the Recent list and file names from titles

**Issue:** [#27](https://github.com/mdadnanengg/notoak/issues/27) · **Priority:** medium · **Blocked by:** #25 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 3:** starts when #25 is merged, because it edits the same extension files.

## Summary

Three small things that make notes easier to find: search that puts the best match first and shows where it matched, a Recent list across all folders, and files named after their titles so that an editor tab and a file listing say what the note is.

## Current behavior

- Search filters notes that contain the text, in list order, and shows only the title (`apps/vscode/src/extension.ts:136-157`, `apps/vscode/src/notes.ts:66-68`).
- With folders, the newest note is no longer at the top of one list.
- A file keeps its date name for good, so a note's tab is labelled with a date and time. This is a known limit of version 0.1 (README, "Known limits of version 1").

## Expected behavior

**Search**

- Covers the notes of every folder; archived notes are not searched.
- Order: notes whose shown title starts with the search text, then notes whose title contains it, then notes whose text contains it. Inside each group, most recently changed first.
- A row shows the shown title, the folder to the right when the note is not in the top folder, and, when the match is in the text, the first matching line below, cut to 100 characters.
- Comparison is unchanged: lower case and the same Unicode form.
- With an empty box, all notes are listed, most recently changed first.

**Recent**

- A third list, above Notes: the ten most recently changed notes of all folders, most recent first, with the folder to the right when not the top folder.
- It reads the same notes the tree reads. Nothing is stored.
- With no notes, it shows the version 0.1 "No notes yet" message.

**File names**

- When the last tab of a note closes, the note is saved, and its file has a date name, the file is renamed by the contract's "named once" rule.
- A note that is not saved, or has unsaved typing, or is empty, is not renamed.
- A rename that fails changes nothing and shows nothing; the date name stays and the next close tries again.
- A file with any other name is never renamed, so each note is renamed at most once.
- The lists refresh after a rename.

## Scope

- `apps/vscode/src/extension.ts`, `notes.ts`, `tree.ts`, `apps/vscode/package.json` (the third view), `apps/vscode/test/notes.test.ts`.
- The file-name function itself comes from #24; this part only calls it.
- The part's document in `docs/`.

## Design

```
 Search notes: stand
+----------------------------------------------------+
| Standup points                                     |
| Meeting notes                                 work |
|   ask who runs the standup on Friday               |
+----------------------------------------------------+

 v RECENT
     [=] Standup points
     [=] App names                           ideas
```

| Where | Words |
|---|---|
| The third list | Recent |

No other string is added.

States: search with title matches, with text matches only, with none; fewer than ten notes; no notes.

## Testing

- `apps/vscode/test/notes.test.ts`: the search order on a fixed set of notes; the excerpt line and its cut; the Recent list's ten across folders; a rename on close; no rename for a non-date name; a clash ends as ` 2`; a failed rename leaves the file as it was.
- Run with at most two workers.
- By hand: tracker question 3; a new note typed, closed and found again under its title; the same in Cursor.

## Acceptance criteria

- [ ] A title match is listed above a text match, whatever their dates.
- [ ] A text match shows the matching line; a title match shows no extra line.
- [ ] Search finds a note in a sub-folder and shows its folder.
- [ ] Recent shows at most ten notes, from all folders, most recently changed first.
- [ ] Closing the tab of a new, saved note leaves one file named after its title, with the same content, and no file under the date name.
- [ ] A note whose file is not date-named is never renamed, also after its title is changed.
- [ ] Two notes with the same title in one folder end as two files.
- [ ] A note with unsaved typing is not renamed.
- [ ] Tracker question 3 is answered in a comment on this issue.

## As built

Choices made while building, where the text above leaves room:

- The editor's search box sorts its rows by its own rule once something is typed (shorter and alphabetical titles first). Notoak turns that off with the quick pick's `sortByLabel` switch, which is outside VS Code's official extension API; VS Code 1.149.1 accepts it (read in its extension host code). An editor that refuses it keeps its own order, and search still works.
- The ranking is VS Code's own layer over the contract's search: which notes match is unchanged, so the conformance tests still hold for both interfaces.
- The excerpt line is trimmed of spaces at both ends before it is cut.
- A folder name and an excerpt are shown as plain text, as titles already were, so `$(` in them never draws an icon.
- A clash when naming a file uses the same code as moving a note: a name counts as taken by the contract's comparison or when the file system has it.
- Renames of note files, by naming, Move, Archive and Restore, run one at a time in a window, because the editor reports each closed tab on its own and two notes of one title closed together would both find the same name free (#46). A rename in Node replaces a file of that name without asking, so the file first gets its new name as a link, which the file system refuses when the name is taken, and then loses its old name; a taken name moves on to the next. Two windows, or the panel and a window, therefore cannot replace each other's file either. On a disk without links (such as FAT) a plain rename follows a last check, and there two windows renaming onto one name in the same instant could still replace a file.
- A file too large to be a note is never renamed. Archived notes are not renamed; a note is named when its tab closes in a note folder.
- A tab closed by Archive, Move or Rename Folder belongs to a file that has moved already, so nothing is renamed then.
- Recent has no row menu; its rows open the note, as in Notes.
- A preview tab that the editor replaces with another note counts as closed, so a saved note opened from a list by a single click may be named when the next one is opened.
- Reopening a closed tab after its note was named opens the old date address, which is empty; the note itself is under its new name in the lists.

## Out of scope

- Renaming a file again when its title changes later.
- A list of recently opened notes that is remembered between sessions.
- Searching archived notes.
- Search in the Claude Code panel, which stays as it is.
