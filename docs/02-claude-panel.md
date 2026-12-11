# Notoak part 2: Claude Code panel (pane, quick box, list, search, edit, archive, /note)

> **Version 0.1.** This document specifies Notoak 0.1 and is kept as it was. Version 0.2 is specified in [10-tracker.md](10-tracker.md) and the documents after it.

**Issue:** [#3](https://github.com/mdadnanengg/notoak/issues/3) · **Priority:** high · **Blocked by:** #2 · **Tracker:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Wave 2:** starts when #2 is merged. This is the trial version: #4 starts only after this panel was used every day for a week.

## Summary

A Claude Code mod that puts a notes pane beside the conversation, so a note can be written without leaving it. It is the smallest useful version of Notoak.

## Scope

- `apps/claude-code/`: the mod.
- `tests/conformance.test.ts`: the mod's format module against the shared sample notes.
- The repository's development tooling for TypeScript: ESLint, Vitest, TypeScript, and the check workflow.

## Current behavior

After #2 the repository has the storage contract and sample notes but nothing that shows or saves a note.

## Expected behavior

Decisions in the tracker that apply: Claude Code interface, Protecting notes, Removing a note, Restoring a note, First use, First version, Saving, Changed elsewhere, No network at run time, the Technology table, and the storage contract.

### What the platform allows

Checked against Claude Code's official documentation and the API types of version 2.1.330.

| Fact | Consequence |
|---|---|
| Mods need Claude Code 2.1.287 or later in the terminal. A pane also draws in local sessions of the desktop app's Code tab and in the VS Code chat panel (extension 2.1.299 or later) | Stated in the README; not offered for ordinary Claude chat |
| A mod names one hooks module in `hooks/hooks.json`. It is an ES module in JavaScript, TypeScript or TSX, loaded as written, and it can import other files of the mod | `register.tsx` imports `notes.ts`; no build step |
| The module has no Node APIs, no timers and no file or network access of its own; everything outside goes through `$` | No `fs` or `path` imports; no packages; no timer-based refresh |
| A pane is opened with `$.ui.open({ id, title, focus })` and drawn by a `ui.render` hook on `Pane`; the answer says whether a surface placed it | The pane; a plain reply when it was not placed |
| The UI is built from the host's own elements, including a text field that takes `rows` for several lines, `onInput` on every change and `onSubmit` on Enter | No HTML or CSS. Enter saves. A new line is typed the way it is in the prompt box |
| A field keeps what is typed in it until it is drawn under another key, and the terminal empties a field on Enter | Fields are filled or emptied by drawing them under a new key, then the keyboard is put back with `$.ui.focus` |
| A field is cut after 100,000 characters over the whole pane, and the desktop app's fields stop typing at 16,384 | A note longer than 16,384 characters is listed and can be archived but cannot be opened, so a cut text is never saved |
| The host refuses to draw a pane that holds a control character other than a tab or a line break, or U+10EEEE | They are left out of what is drawn and typed; a note that holds one is listed but cannot be opened |
| A text is read as UTF-8, and a byte that is not shows as U+FFFD | A note that holds U+FFFD is listed but cannot be opened or archived, so what the file held is never lost |
| In the desktop app a field of one line has a fixed width and a field of several lines fills the panel. Every field with an Enter hint gets a button of its own; without a hint Enter submits and Shift+Enter makes a new line | There the title has two lines and no field has a hint; one **save** button stands under the fields |
| A mod can draw in the line under the prompt (`SessionMode`), in the row above the prompt and in the desktop app's right-click menu; not in the prompt box, its plus menu, the top bar or its three-dot menu. In the desktop app's line under the prompt only text and buttons are kept | One Notoak button in the line under the prompt, beside what other mods draw there |
| A pane's keyboard is refused while another element holds it, such as a button the terminal's keys are on | After the button the panel can open without the keyboard; `/note` gives it the keyboard |
| A submit starts no model turn unless the mod asks for one | Saving sends nothing to the model |
| `$.fs` offers read, write, list, exists and stat. Write creates missing folders and replaces the file in place, not all-or-nothing. There is no move, rename or delete | Archiving is a copy, a check, then emptying the original |
| A listing gives each file's name, size and modified time | Only changed files need re-reading |
| `$.store` is kept between sessions and shared by all of them; `$.state` is for the session | Unsaved text goes in the store. It holds one unsaved text: the last one typed in any session |
| A setting is a `userConfig` field in the manifest; one of its types is `directory`; users change it in the configuration panel. In the terminal that is a plain text box; the value is handed over as typed, `~` is not expanded, and an emptied field is an empty text | The folder setting; a path that is not full is taken from the home folder |
| A command is registered at session start and answered by a `command.run` hook. Its reply is read by the model unless returned as display-only; the line typed after the command can be read by it either way | The reply to `/note` is display-only and never contains note text |
| `claude plugin validate` follows `$` only into functions declared at the top of a file | Helpers are top-level functions |

### Files added

```
apps/claude-code/
├── .claude-plugin/plugin.json     name notoak, version, description, author, the folder setting, the types file
├── hooks/hooks.json               { "modules": ["./register.tsx"] }
├── hooks/register.tsx             the pane, the command and the file calls
├── hooks/notes.ts                 the storage contract as plain functions; uses no `$`
├── types/index.d.ts               the values the pane keeps for the session
└── tests/notoak.test.ts           the pane's behaviour
tests/conformance.test.ts
eslint.config.mjs
.github/workflows/check.yml
package.json                       adds ESLint, Vitest and TypeScript, with typescript-eslint and @types/node
                                   so that they can read TypeScript and the test can read files, and the
                                   scripts lint, typecheck, test and check
.gitignore                         leaves out the types Claude Code writes into the mod's folder
```

### `hooks/notes.ts`

Plain functions with no `$`, so they can be tested outside Claude Code: parse a file's text into title and text; build a file's text from title and text; shown title; is-a-note; sort; search; the name for a new note from a time and the set of names in use; the time a name stands for; whether two notes have the same title and text.

### Storage

- **Folder:** the `folder` setting, of type `directory`; when empty, `Notoak` under the home folder, read from the `USERPROFILE` environment variable on Windows and `HOME` elsewhere; the session is on Windows when its folder does not start with `/`. A path that is not full, with or without `~/` in front, is taken from the home folder, so notes never land in the open project. Created by the first save.
- **Loading:** list the folder; for each `.txt` file of at most 1 MB (1,048,576 bytes), re-read it only if its name, size or modified time differ from the last load. A file that cannot be read is skipped. The `archive` folder is not loaded.
- **Refresh:** when the pane opens, when it takes the keyboard, and after each save or archive. A session start reads no note; after a reload of the mod, in a session whose panel was opened, the list is loaded without holding up the session.
- **New note:** the name rule in the contract; check that the name is free, then write.
- **Edit:** the conflict rule in the contract, comparing title and text.
- **Archive:** the three steps in the contract, stopping at the first failure. The note archived is the one in the file at that moment. Just before step 3 the original is read again, and if it changed meanwhile that is a failure.
- **Failure:** a failed write shows the "cannot save" message and leaves the typed text where it was.

### Interface

- **Open:** `/note` opens the pane with the keyboard in the title field. The Notoak button in the line under the prompt opens the pane, and closes it when it is shown; unsaved text stays. The button shows nothing when no surface can place the pane. If no surface can place the pane, the command replies "Notoak could not open its panel here." Every reply is display-only.
- **Quick box:** a one-line title field and a several-line note field. In the desktop app the title field is two lines tall, and a line break typed in it becomes a space. There the box is one two-line note field until it is typed in, opened by `/note`, holds unsaved text or holds a note being edited; a save, or **save** with both fields empty, closes it again. Enter in either saves the note, shows "Saved", clears both fields and puts the new note on top. The Enter hint on each field reads `save`; the desktop app has one `save` button instead. Messages are a line in the quick box, under the fields, until the next change. Text typed while a file is being read or written stays in the fields, and an Enter on it saves it once that is done. When nothing can be saved because both fields are empty or only spaces, nothing happens.
- **Unsaved text:** written to the mod's store on every change and cleared on save, so it is still there after a redraw, a reload of the mod or a restart of Claude Code. Ctrl+C in a field empties that field in the terminal, as it empties the prompt box, and counts as a change.
- **List:** each note is one card: shown title, up to three lines of text, then **Edit** and **Archive**. From 80 columns two cards stand side by side. A line of text that stands in for a missing title is not repeated. Text that does not fit a row is cut.
- **Search:** a field above the list that narrows it on every change, by the rule in the contract. Enter does nothing more; its hint reads `Search notes` except in the desktop app, which would draw it as a button.
- **Edit:** choosing an entry, by its title or **Edit**, loads it into the quick box with **Archive** beside it; Enter saves the edit. Enter on an edit that changed nothing empties the fields and writes nothing. Unsaved text in the box is first saved as Enter would save it; if that fails the box stays as it is.
- **Archive:** no question is asked, because it can be undone in VS Code or by moving the file back. It shows "Note archived". An unsaved edit is first saved as Enter would save it; if that fails, or the note changed elsewhere, nothing is archived. **Archive** on a card archives that note as it is in its file and leaves the quick box as it is, unless the note is the one being edited. A note that cannot be opened can be archived from its card, except one that is not UTF-8.
- **Keys:** Escape hands the keyboard back to the prompt box, as it does for every pane.

### Privacy

- The module calls only `$.ui`, `$.command`, `$.fs`, `$.state`, `$.store` and `$.env`, and reads the one setting passed to it. It calls none of: `$.process`, the network, `$.model`, `$.tool`, `$.prompt`, `$.agent`.
- No hook on prompts, tools or the system prompt is registered. The hooks are the session's start, a surface joining it, the command, the panel's focus, and the drawing of the pane and of the line under the prompt.
- **`/note some text` is not part of version 1.** It was to be added only if question 1 in the tracker is answered "no". The answer is that it can: in print mode and in the desktop app the typed line is part of the next request.

### Design

The layout, words and states are those in the tracker. The pane uses the host's own text fields and buttons, so it follows every theme and adds no colour; the cards' border and background are the host theme's.

## Testing

| What | How |
|---|---|
| The format module against the shared sample notes | `tests/conformance.test.ts`, run by Vitest: reads `packages/note-format/fixtures/`, sets each sample's modified time as `expected.json` says, and checks titles, shown titles, text, order, the four searches and the write example |
| The pane's behaviour | `apps/claude-code/tests/notoak.test.ts`, run by `claude plugin test`, with the file calls stubbed: save, empty save refused, edit, conflict, each step of archive failing in turn, unsaved text kept, the pane not placed |
| The manifest and the module's calls | `claude plugin validate apps/claude-code --strict` |
| By hand, in Claude Code | Every acceptance criterion marked *(by hand)* below, in the terminal and in the desktop app |
| Every pull request | `.github/workflows/check.yml` runs `npm run check`: format, lint, typecheck and the Vitest tests. The typecheck covers the format module and the conformance test; the types the rest of the mod needs are written by Claude Code and are not in the repository. It then runs `claude plugin test apps/claude-code` with Claude Code 2.1.330 from npm, which needs no account |

## Acceptance criteria

- [ ] `claude plugin validate apps/claude-code --strict` passes, and the calls it reports include none of `process`, network, `model`, `tool`, `prompt` or `agent`.
- [ ] `claude plugin test apps/claude-code` passes.
- [ ] `npm run check` passes at the repository root, including the conformance test for all seven samples, the archived sample, four searches and the write example.
- [ ] `hooks/notes.ts` contains no use of `$`.
- [ ] *(by hand)* `/note` opens the pane with the cursor in the title field; a title and text followed by Enter create one file whose name matches `YYYYMMDD-HHMMSS-mmm.txt` and whose bytes match the write example.
- [ ] Enter with both fields empty creates no file.
- [ ] Editing a note changes that file and creates no other.
- [ ] With a note open in the pane, changing its file in another program and then saving leaves two files and shows the "changed elsewhere" message; the same happens when the file was removed.
- [ ] Archive leaves a file in `archive` with the note's title and text and a zero-length original, and the note is gone from the list and from search.
- [ ] With step 1 or step 2 of Archive made to fail, the original still holds the note and the "cannot save" message is shown.
- [ ] *(by hand)* Text typed but not saved is still in the fields after the mod is reloaded and after Claude Code is restarted.
- [ ] With the notes folder made read-only, saving shows the "cannot save" message and the typed text is still in the fields.
- [ ] A folder of 300 sample notes opens, and a second open re-reads no file that did not change.
- [ ] *(by hand)* With the debug log on, a session of saving, searching, editing and archiving shows no model request caused by Notoak.
- [ ] The module writes an empty file only as step 3 of Archive.
- [ ] Every string the pane shows, and the command's and setting's descriptions, are in "Words on screen" in the tracker.
- [ ] Questions 1 to 4 in the tracker are answered in a comment on this issue.
- [ ] The README's *Claude Code* section says how to load the mod from the repository and how to open the pane.
- [ ] The tracker's "no private information" criterion holds for this change.

## Out of scope

- Showing or restoring archived notes.
- Deleting a note for good.
- Saving while typing, lists that continue on Enter, and a keyboard shortcut of the mod's own.
- Capturing with `/note some text`, unless question 1 allows it.
- Letting the model read, search or summarise notes.
- Installing from a plugin source (#5).
