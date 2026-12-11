# The storage contract (version 2)

A change to this contract goes through [issue #23](https://github.com/mdadnanengg/notoak/issues/23) and updates the fixtures first. Version 1 was specified in [issue #1](https://github.com/mdadnanengg/notoak/issues/1); every rule of it that is not changed here still holds.

The contract between the two interfaces.

## Folder

```
Notoak/                              the notes folder
├── 20261130-101502-114.txt          a note with its date name
├── Standup points.txt               a note named after its title
├── work/                            a note folder
│   ├── App names.txt
│   └── meetings/                    a note folder inside it, any depth
│       └── 20261201-090000-000.txt
├── archive/                         archived notes, each at the path it had
│   ├── 20261128-173045-902.txt
│   └── work/
│       └── Last sprint.txt
└── .git/                            not a note folder: its name starts with a dot
```

## Files

- A note is a file with the extension `.txt`, at most 1 MB, in the notes folder or in any sub-folder of it, at any depth. A file larger than 1 MB is ignored.
- Not note folders: `archive` directly inside the notes folder, compared without regard to case, and every folder whose name starts with a dot, with everything inside them.
- An archived note is such a file inside `archive`, at the same path it had in the notes folder: `work/Standup points.txt` is archived as `archive/work/Standup points.txt`. A dot folder inside `archive` is not looked into either, and neither is a folder named `archive` directly inside `archive`.
- A path is read with either `/` or `\` between its parts. A file whose own name holds a `\`, which only Linux and macOS allow, may therefore be misread; Notoak never makes such a name.
- Every other file is ignored.
- Encoding is UTF-8. A byte-order mark at the start is ignored when reading and never added to a file. A file that already has one keeps it when it is saved in VS Code, and loses it when the Claude Code panel writes it.
- Any `.txt` file put in a note folder by another program is a note, whatever its name.

## File names

- A new note's name is its creation time in local time, to the millisecond: `YYYYMMDD-HHMMSS-mmm.txt`, its **date name**. If that name exists, add one millisecond until it is free.
- **Named once.** When the VS Code extension closes the tab of a saved note whose file has a date name, it renames the file to the note's shown title plus `.txt`, by the rule below. A file with any other name is never renamed by Notoak.
- The Claude Code panel never renames a file.
- **From shown title to file name:**
  1. Replace each of `\ / : * ? " < > |` and each control character with a space.
  2. Make each run of spaces one space.
  3. Remove spaces and dots from both ends.
  4. Keep the first 80 characters.
  5. Remove spaces and dots from the end again.

  If nothing is left, or the result, or its part before the first dot, is a name Windows reserves (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to `LPT9`, and `COM` or `LPT` with a raised `¹`, `²` or `³`, in any case, with spaces at its end ignored), or the result plus `.txt` is a date name, the file keeps its date name.

- **A taken name.** If a file of that name is already in the folder, compared without regard to case and in the same Unicode form (NFC), add ` 2`, then ` 3`, and so on, before the extension.
- A folder's name follows the same rule, without the extension.

## Reading

- Line endings are turned into `\n` in memory.
- Line 1 is the title. The text is everything after line 1, with one leading empty line dropped if there is one, and trailing empty lines dropped.
- **Shown title:** the title, or, when it is empty, the first non-empty line of the text.
- A file whose title and text are both empty or only spaces is **not a note**.

## Writing

- Title, an empty line, the text, one final line ending.
- An existing file keeps the kind of line ending it had (Windows endings if it contained any). A new file uses `\n`.
- An empty note is never created.
- An interface writes a file only when the user changed that note.

## Order and search

- Newest first by the file's modified time; equal times are ordered by file name, later name first.
- **Inside one folder:** folders first, by name in lower case; then notes, by the rule above.
- **Across folders** (the panel's cards, the Recent list, search): the rule above on all notes together.
- A note matches a search when the search text appears in its title or text. Both sides are compared in lower case and in the same Unicode form (NFC). Notes of every note folder are searched; archived notes are not.

## Conflict handling

- **Claude Code panel:** it keeps the title and text it loaded. Before saving an edit it reads the file again. If the file is missing, or its title or text differ from what was loaded, it does not overwrite: it saves the user's version as a new note and shows the "changed elsewhere" message. No timestamps and no hashes are used.
- **VS Code:** the note is an editor document. If its file changed on disk while it has unsaved typing, the editor asks before overwriting.

## Moving a note

Archive, restore and moving a note into another folder all move the file to a folder that may already hold a file of the same name. Then a date name moves on one millisecond until it is free, and any other name gets ` 2`, ` 3` and so on, as under "A taken name".

## Archive and restore

- **VS Code archive:** move the file to its mirrored path inside `archive`, making the folders it needs.
- **VS Code restore:** move it back to the folder it came from, and make that folder again if it is gone.
- **Claude Code panel archive:** the mod API cannot move or remove a file, so, in this order, stopping at the first failure:
  1. write the note to its mirrored path inside `archive` under the same name, or the next free name;
  2. read that file back and confirm its title and text match;
  3. write the original as empty.

  A failure after step 1 leaves the note in both places, never in neither.

## Cleanup

An empty file is not a note. Whenever the VS Code extension loads the notes, it removes every zero-length `.txt` file in the notes folder, its note folders and `archive`, whatever its name, if the file was last changed more than one minute ago. The wait keeps it away from a file that is still being written. Nothing else is ever removed.

## Sync

- Sync covers note files and archived note files only. Any other file is neither uploaded nor removed.
- A second version kept by sync is an ordinary note beside the first, named `<name> (from <device>).txt`, with ` 2`, ` 3` added when that name is taken. `<device>` follows the file-name rule.
- Sync keeps its own data inside the `.git` folder, which is a dot folder and so not a note folder. Nothing else is added to the notes folder.

## Between the interfaces

- The panel lists and edits notes in every note folder, writes new notes to the top folder, and archives a note to its mirrored path in `archive`.
- If VS Code renames or moves a note that the panel has loaded, the panel's conflict rule applies: the file is missing, so the person's version is saved as a new note.

## Error handling

- A file that cannot be read is skipped; the rest of the list still loads. A folder that cannot be read is skipped the same way.
- A folder that does not exist is created by the first save. If it cannot be created or written, the "cannot save" message is shown and the user's text stays where it was.
- A failed archive or restore changes nothing and shows the same message.

## Compatibility between the interfaces

- Both must produce exactly what the shared `expected.json` says for the shared sample notes: each note's folder, title, text and position; which paths are notes, archived notes or neither; and, for the VS Code module, the file name made from each sample title.
- A folder named `Archive` beside `archive` cannot be checked out on Windows or macOS, so the upper-case spellings are sample paths in `expected.json`, not folders on disk.
- An interface ignores what it does not understand and never rewrites a file it did not change.
- A file in an encoding other than UTF-8 may show wrong characters; this is a stated limit.
