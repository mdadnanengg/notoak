# Notoak 0.2 part 3: Claude Code panel shows notes from every folder

**Issue:** [#26](https://github.com/mdadnanengg/notoak/issues/26) · **Priority:** medium · **Blocked by:** #24 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 2:** starts when #24 is merged. Runs beside #25 and #28.

## Summary

Once VS Code can put notes in folders, a note moved into a folder would vanish from the Claude Code panel. The panel is changed so that it lists the notes of every folder and says which folder each is in. It gets no folder tools of its own.

## Current behavior

- The panel lists one folder and skips every entry that is not a file (`apps/claude-code/hooks/register.tsx:307-309`).
- Archive writes the note into `archive` under the same name, checks it, then empties the original (`apps/claude-code/hooks/register.tsx:446-461`).
- A new note is written to the notes folder (`apps/claude-code/hooks/register.tsx:419`).

## Expected behavior

Follows the storage contract, version 2.

- The panel walks the notes folder and every note folder under it. It never enters `archive` or a folder whose name starts with a dot.
- Cards are in one list, most recently changed first across all folders.
- A card of a note that is not in the top folder shows its folder path under the title, for example `work/meetings`.
- Search covers the notes of every folder.
- Editing a note writes it back where it is.
- A new note goes to the top folder.
- Archive writes the note to the same path inside `archive`, then checks and empties the original as today. If the mod's write cannot make a missing folder (tracker question 1), the note is archived at the top of `archive` instead.
- A folder that cannot be listed is skipped; the rest still loads.
- The panel never renames, moves or removes anything, as before.

## Scope

- `apps/claude-code/hooks/register.tsx` and `apps/claude-code/tests/notoak.test.ts`.
- The version in `apps/claude-code/.claude-plugin/plugin.json` is left for #30.
- The part's document in `docs/`.

## Design

```
+------------------------------------------+
| App names                                |
| ideas                                    |
| - Notoak                                 |
| - Oaknote                                |
| Edit  Archive                            |
+------------------------------------------+
```

The folder path is plain text in the host's own quieter text style. No new words are added: the path is the folder's own name.

States: no folders; notes in several folders; a note two levels deep; a folder that cannot be listed.

## Testing

- `claude plugin test`: notes in sub-folders are listed in the right order with their folder; a dot folder and `archive` are not walked; search finds a note in a sub-folder; an edit writes to the same path; archive from a sub-folder ends with the note in `archive` and the original empty.
- `claude plugin validate . --strict` reports no call the panel did not use before.

## Acceptance criteria

- [ ] A note in any note folder appears in the panel with its folder path on the card.
- [ ] A note in the top folder shows no folder path.
- [ ] No file inside `.git`, another dot folder or `archive` is ever listed.
- [ ] Editing a note in a sub-folder leaves it in that sub-folder.
- [ ] Archiving a note from a sub-folder leaves its text in `archive` and never in neither place.
- [ ] A new note is written to the top folder.
- [ ] The validator's list of calls the module makes is unchanged.
- [ ] Tracker question 1 is answered in a comment on this issue.

## Out of scope

- Creating, renaming or removing folders, and moving notes, from the panel.
- Choosing a folder for a new note in the panel.
- Sync from the panel.
- Restore from the panel, as in version 0.1.

## Answer to tracker question 1

The mod's file write makes the folders a path needs. The API types that ship with Claude Code (2.1.341) say of `$.fs.write`: "Writes a file, creating it and its directories as needed." This was not tried in a live session, and the same text was not found in Claude Code 2.1.330. The panel archives a note at its own path inside `archive`, and nothing falls back to the top of `archive`.
