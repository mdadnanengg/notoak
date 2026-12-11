# Notoak 0.2 part 1: storage contract version 2, sample notes and both format modules

**Issue:** [#24](https://github.com/mdadnanengg/notoak/issues/24) · **Priority:** high · **Blocked by:** none · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 1:** starts now.

## Summary

Every other part of the upgrade needs rules that version 1 of the storage contract does not have: notes in sub-folders, archived notes that remember their folder, file names made from titles, and which files sync may touch. This part writes version 2 of the contract, extends the sample notes, and brings both format modules up to it. No behaviour a person can see changes yet.

## Current behavior

- The contract knows one flat folder: "A note is one file directly inside the notes folder", and "Every other sub-folder and file is ignored" (`packages/note-format/README.md`, Files).
- A file's name "never changes afterwards" (same section).
- Only zero-length files with a date name are cleaned up (`packages/note-format/README.md`, Cleanup; `apps/vscode/src/notes.ts:105-117`).
- Both format modules judge a file by its name and size only (`isNoteFile` in `apps/vscode/src/format.ts` and `apps/claude-code/hooks/notes.ts:9`).

## Expected behavior

`packages/note-format/README.md` becomes "The storage contract (version 2)". Everything not listed here stays as in version 1.

**Folders**

- A note is a `.txt` file, at most 1 MB, in the notes folder or in any sub-folder of it, at any depth.
- Not note folders: `archive` directly inside the notes folder (compared without regard to case), and every folder whose name starts with a dot, with everything inside it.
- An archived note is such a file inside `archive`, at the same path it had in the notes folder: `work/Standup points.txt` is archived as `archive/work/Standup points.txt`. Restore moves it back and makes the folder again if it is gone.
- A folder's name follows the file-name rule below, without the extension.

**File names**

- A new note still gets a date name.
- **Named once.** When the VS Code extension closes the tab of a saved note whose file has a date name, it renames the file to its shown title plus `.txt`. A file with any other name is never renamed by Notoak.
- From shown title to file name: replace each of `\ / : * ? " < > |` and each control character with a space; make runs of spaces one space; remove spaces and dots from both ends; keep the first 80 characters; remove spaces and dots from the end again. If nothing is left, or the result is a name Windows reserves (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to `LPT9`, in any case), or it looks like a date name, the file keeps its date name.
- If a file of that name is already in the folder (compared without regard to case), add ` 2`, then ` 3`, and so on, before the extension.
- The Claude Code panel never renames a file.

**Order**

- Inside one folder: folders first, by name in lower case; then notes, by the version 1 rule.
- Across folders (the panel's cards, the Recent list, search): the version 1 rule on all notes together.

**Cleanup**

- Whenever the VS Code extension loads the notes, it removes every zero-length `.txt` file in the notes folder, its note folders and `archive`, whatever its name, if the file was last changed more than one minute ago. Nothing else is removed.

**Sync**

- Sync covers note files and archived note files only. Any other file is neither uploaded nor removed.
- A second version kept by sync is an ordinary note beside the first, named `<name> (from <device>).txt`, with ` 2`, ` 3` added when that name is taken. `<device>` follows the file-name rule.
- Sync keeps its own data inside the `.git` folder, which the contract already ignores as a dot folder. Nothing else is added to the notes folder.

**Between the interfaces**

- The panel lists and edits notes in every note folder, writes new notes to the top folder, and archives a note to its mirrored path in `archive`.
- If VS Code renames or moves a note that the panel has loaded, the panel's existing rule applies: the file is missing, so the person's version is saved as a new note.

**Format modules.** Both modules get one new plain function that says whether a path, given relative to the notes folder, is a note, an archived note or neither. The VS Code module also gets the function that makes a file name from a shown title. Neither function touches the disk.

## Scope

- `packages/note-format/README.md`: the contract, version 2.
- `packages/note-format/fixtures/`: add a note in a sub-folder, one two levels deep, one in a dot folder (not a note), one in `archive/<folder>/`, and a folder named `Archive` in upper case at the top. `expected.json` gains the folder of each note and a list of title and file-name pairs.
- `apps/vscode/src/format.ts` and `apps/claude-code/hooks/notes.ts`: the two functions above.
- `tests/conformance.test.ts`: checks both modules on the new samples, and the VS Code module on the name pairs.
- `docs/`: mark documents `00` to `05` as version 0.1, kept as they are, and add one specification document for the tracker and for each part of this upgrade, written from the issues.
- No change to the lists, commands or panel.

## Testing

- `npm run check` at the root: the conformance test passes for both modules.
- Name pairs cover at least: an ordinary title, each forbidden character, a title of only dots, a title longer than 80 characters, `con`, a title that is a date name, and a taken name.
- `claude plugin test` still passes unchanged.

## Acceptance criteria

- [ ] The contract's heading says version 2 and holds every rule in "Expected behavior".
- [ ] The sample notes include each new case, and `expected.json` says what each must produce.
- [ ] Both format modules give the same answer for every sample path: note, archived note or neither.
- [ ] A path inside `.git` or any other dot folder is never a note.
- [ ] The file-name function returns the expected name for every pair, and keeps the date name where the rule says so.
- [ ] The existing version 1 samples still produce what they did.
- [ ] `docs/` holds the eight new documents, and `00` to `05` are marked as version 0.1.
- [ ] Both interfaces behave exactly as before for a flat notes folder.

## Out of scope

- Showing folders anywhere (#25, #26).
- Renaming any file (#27).
- Any git code (#28).

## Decided while building

- The contract itself, as built, is [packages/note-format/README.md](../packages/note-format/README.md). Where this document and the contract differ, the contract wins.
- A name clash when a note is archived, restored or moved: a date name moves on one millisecond, as in version 0.1; any other name gets ` 2`, ` 3` and so on, as for a taken title name (decided by the owner on 2026-12-11).
- A folder named `Archive` beside `archive` cannot be checked out on Windows or macOS, so the upper-case spellings are sample paths in `expected.json` rather than a folder among the sample notes.
- Windows reserves a name such as `NUL` with any extension too, and `COM¹` to `COM³` and `LPT¹` to `LPT³`, so a title whose part before the first dot, without spaces at its end, is reserved also keeps its date name.
- A taken name is compared in lower case and in the same Unicode form (NFC), because macOS treats two forms of the same letters as one name and a rename there would replace the other file.
- A path is read with either `/` or `\` between its parts; a file whose own name holds a `\` (Linux and macOS only) may be misread. Notoak never makes such a name.
- The functions are `kindOf(path)` in both format modules and `nameFromTitle(title, namesInUse)` in the VS Code module.
