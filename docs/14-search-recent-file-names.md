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

## Out of scope

- Renaming a file again when its title changes later.
- A list of recently opened notes that is remembered between sessions.
- Searching archived notes.
- Search in the Claude Code panel, which stays as it is.
