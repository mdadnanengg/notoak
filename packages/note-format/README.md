# The storage contract (version 1)

A change to this contract goes through [issue #1](https://github.com/mdadnanengg/notoak/issues/1) and updates the fixtures first.

The contract between the two interfaces.

## Folder

```
Notoak/                      the notes folder
├── 20261130-101502-114.txt  a note
└── archive/                 archived notes; the name is lower case, exactly
    └── 20261128-173045-902.txt
```

## Files

- A note is one file directly inside the notes folder with the extension `.txt`. An archived note is one such file directly inside `archive`. Every other sub-folder and file is ignored. A file larger than 1 MB is ignored.
- Encoding is UTF-8. A byte-order mark at the start is ignored when reading and never added to a file. A file that already has one keeps it when it is saved in VS Code, and loses it when the Claude Code panel writes it.
- A new note's name is its creation time in local time, to the millisecond: `YYYYMMDD-HHMMSS-mmm.txt`. If that name exists, add one millisecond until it is free. The name never changes afterwards, including when the note is archived or restored.
- Any `.txt` file put in the folder by another program is a note, whatever its name.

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
- A note matches a search when the search text appears in its title or text. Both sides are compared in lower case and in the same Unicode form (NFC). Archived notes are not searched.

## Conflict handling

- **Claude Code panel:** it keeps the title and text it loaded. Before saving an edit it reads the file again. If the file is missing, or its title or text differ from what was loaded, it does not overwrite: it saves the user's version as a new note and shows the "changed elsewhere" message. No timestamps and no hashes are used.
- **VS Code:** the note is an editor document. If its file changed on disk while it has unsaved typing, the editor asks before overwriting.

## Archive and restore

- **VS Code archive:** move the file into `archive`. If a file of that name is already there, the name moves on one millisecond until it is free.
- **VS Code restore:** move it back, by the same rule.
- **Claude Code panel archive:** the mod API cannot move or remove a file, so, in this order, stopping at the first failure:
  1. write the note into `archive` under the same name, or the next free name;
  2. read that file back and confirm its title and text match;
  3. write the original as empty.

  A failure after step 1 leaves the note in both places, never in neither.

- **Cleanup:** an empty file is not a note. Whenever the VS Code extension loads the folder, it removes files that are zero bytes long, carry a Notoak-style name, and were last changed more than one minute ago. The wait keeps it away from a file that is still being written. Nothing else is ever removed.

## Error handling

- A file that cannot be read is skipped; the rest of the list still loads.
- A folder that does not exist is created by the first save. If it cannot be created or written, the "cannot save" message is shown and the user's text stays where it was.
- A failed archive or restore changes nothing and shows the same message.

## Compatibility between the interfaces

- Both must produce exactly what the shared `expected.json` says for the shared sample notes.
- An interface ignores what it does not understand and never rewrites a file it did not change.
- A file in an encoding other than UTF-8 may show wrong characters; this is a stated limit, not handled in version 1.
