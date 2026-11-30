# Notoak: foundation, Claude Code panel, VS Code extension, distribution, release check (tracking)

**Issue:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Priority:** high · **Status of this document:** final for version 1

## Summary

Notoak is a small, local-first notes tool for developers. It solves one problem: writing something down should not mean leaving the place you are working in. A note is a title and plain text, nothing more.

It has two interfaces on one folder of plain `.txt` files: a panel in **Claude Code** and a native side-bar view in **VS Code**. A note written in one appears in the other.

This document is the parent specification. Each part of the work has its own issue and its own document in `docs/`. **The documents are the source of truth; an issue's checklist is a copy made when it was filed.**

## Issues

| # | Part | Priority | Blocked by | Specification |
|---|---|---|---|---|
| [#2](https://github.com/mdadnanengg/notoak/issues/2) | Foundation: storage contract, shared fixtures, repository basics | high | none | [01-foundation.md](01-foundation.md) |
| [#3](https://github.com/mdadnanengg/notoak/issues/3) | Claude Code panel | high | #2 | [02-claude-panel.md](02-claude-panel.md) |
| [#4](https://github.com/mdadnanengg/notoak/issues/4) | VS Code extension | medium | #3 | [03-vscode-extension.md](03-vscode-extension.md) |
| [#5](https://github.com/mdadnanengg/notoak/issues/5) | Distribution preparation, without publishing | medium | #4 | [04-publishing.md](04-publishing.md) |
| [#6](https://github.com/mdadnanengg/notoak/issues/6) | Release check and publishing | low | #5 | [05-release-check.md](05-release-check.md) |

## Decisions (already made, don't reopen)

| Topic | Decision |
|---|---|
| Name | **Notoak**. Repository `notoak`. No extension of that name was found in the VS Code Marketplace or Open VSX on 2026-11-30. Whether each store accepts the name is known only when publishing (question 12). |
| What a note is | A title and plain text. No formatting of any kind. |
| Where notes live | One folder on the user's computer: `Notoak` in the home folder unless changed in a setting. Created on the first save. One `.txt` file per note. No account, no database, no backend. |
| Source of truth | The files in that folder. Neither interface keeps its own copy of a note. |
| Protecting notes | Notoak never deletes a note that has text, and normal use should not lose one. What it protects against, and what it cannot, is listed under "Protecting notes from loss". |
| Removing a note | **Archive**, never delete. An archived note moves to the `archive` folder inside the notes folder. To remove a note for good, the user deletes its file. |
| Restoring a note | **VS Code only** in version 1. The Claude Code panel can archive but not restore. |
| First use | No setup step and no question. The empty view shows where notes are kept. |
| Claude Code interface | A **Claude Code mod**: a pane beside the conversation. Not available in ordinary Claude chat. |
| VS Code interface | **Native lists**, built from VS Code's tree views with no custom page: its own icon in the activity bar, a Notes list and an Archived Notes list. A note opens as its text file in an editor tab. Works in editors built on VS Code, such as Cursor. |
| Order | The Claude Code panel first, as a small trial. The VS Code extension starts after the panel was used daily for a week and what was learned is written on issue #1. |
| First version | Add, edit, archive and search notes in both interfaces; restore in VS Code; one quick way in from the keyboard in each. |
| Saving | Claude Code panel: Enter saves, because Enter submits a text field there. VS Code: the note's file is saved about a second after typing stops. |
| Changed elsewhere | Claude Code panel: the rule in the storage contract. VS Code: the editor's own handling of a file that changed on disk, which asks before overwriting. |
| No network at run time | While running, neither interface makes a network request, and neither has telemetry. This is about Notoak's own code. Installing, updating and publishing go through the stores and GitHub and naturally use the network. |
| Code shared between interfaces | None at run time. They share the storage contract, the sample notes and these documents. |
| Distribution | The repository as a plugin source for Claude Code; the VS Code Marketplace and Open VSX for the extension. Nothing is published until the release check passes and the owner decides. |
| Cost and licence | Free and open source. MIT. |

## Technology

| Area | Final choice | Note |
|---|---|---|
| Language | TypeScript | Both interfaces |
| Claude Code interface | The Claude Code mod API: a plugin with one hooks module | Terminal needs Claude Code 2.1.287 or later; the VS Code chat panel needs extension 2.1.299 or later |
| Claude Code panel UI | The host's own elements (text, text field, button) through the mod API | **Not HTML and CSS.** A mod's module has no document to draw into; it returns elements from a table the host provides |
| VS Code interface | The VS Code Extension API: an activity-bar view container, two tree views, commands, the quick-pick box and ordinary text documents | No webview |
| Storage | The local file system, plain `.txt` files | |
| File operations | VS Code: Node's `fs/promises`. Claude Code: the mod API's `$.fs`, which offers read, write, list, exists and stat | **Node's `fs` is not available inside a mod**, and `$.fs` has no move, rename or delete |
| Build | VS Code: esbuild, one bundle. Claude Code: none; the module is loaded as written | |
| Testing | Vitest: both format modules against the shared fixtures, and the VS Code file functions. `claude plugin validate` and `claude plugin test` for the mod's pane | The mod's own test runner supplies a stubbed `$` |
| Linting | ESLint, one configuration at the repository root | |
| Formatting | Prettier, at the root; the fixtures are excluded | |
| Version control | Git and GitHub | |
| Licence | MIT | |

**Not used in version 1:** React, Next.js or any UI framework; a database; a backend; a cache server; any cloud service; a monorepo tool; any dependency at run time.

## Architecture

```
            +--------------------+        +--------------------+
            |  Claude Code mod   |        |  VS Code extension |
            |  apps/claude-code  |        |  apps/vscode       |
            |  own UI, own file  |        |  own UI, own file  |
            |  calls ($.fs)      |        |  calls (Node fs)   |
            +---------+----------+        +----------+---------+
                      |   both follow the storage    |
                      |   contract, version 1        |
                      v                              v
                 +----------------------------------------+
                 |  Notoak/            the notes folder   |
                 |  ├── <timestamp>.txt                   |
                 |  └── archive/                          |
                 |      └── <timestamp>.txt               |
                 +----------------------------------------+
```

- The folder is the source of truth. An interface reads it, shows it and writes to it; it holds no second copy of a note.
- The two interfaces never talk to each other. Each sees the other's work only as files appearing and changing.
- Each interface implements the contract itself, as a small module of plain functions. One test at the repository root runs **both** modules against the same sample notes, so they cannot drift apart.

## Protecting notes from loss

Notoak is built so that the situations below end with the user's text in a file.

| Situation | What protects the text |
|---|---|
| Typing, then scrolling, switching tabs or hiding the side bar | VS Code: the note is an open editor document, saved about a second after typing stops and when it loses focus |
| Closing a note's tab | VS Code: the note is normally already saved; if not, the editor asks before closing |
| Reloading the window, or quitting and reopening the editor | VS Code: as above, and anything still unsaved is restored by the editor's own backup of unsaved files, which is on by default |
| Text typed in the panel and not yet saved, then the pane is redrawn, the mod reloads or Claude Code is restarted | The panel writes the unsaved text to the mod's own store on every change and shows it again |
| The note changed in the other interface or another program | Never overwritten without a choice: the panel saves the user's version as a new note; VS Code asks |
| Two notes created at the same instant | File names carry milliseconds, and creating a note never replaces an existing file |
| Removing a note | It is archived, not deleted. The panel confirms the archived copy before it empties the original |
| The folder is missing or cannot be written | The text stays on screen and a message says what is wrong |

**What Notoak cannot promise:**

- Text typed in the last second before a crash or power cut.
- A write by the Claude Code panel that is interrupted half-way. The mod API does not say its write is all-or-nothing (question 2).
- A disk that fails, or a file changed or deleted by the user, another program or a cloud-drive client.
- Unsaved text in VS Code if the user has turned the editor's backup of unsaved files off.

## Build order

One owner builds every part.

| Wave | Part | Starts when | Why |
|---|---|---|---|
| 1 | #2 | Now | Both interfaces are built against the contract and the sample notes |
| 2 | #3 | #2 is merged | The smallest working version; it proves the idea |
| 3 | #4 | #3 is merged **and** the panel was used daily for a week, with findings written on #1 | Real use changes what the extension should do |
| 4 | #5 | #4 is merged | Both interfaces exist and can be packaged |
| 5 | #6 | #5 is merged | Checks the whole tool, then publishes |

### Rules every part follows

1. One branch and one pull request per issue; the pull request closes its issue. After the first commit, which added these documents, nothing is pushed straight to `main`.
2. Stay inside the files your issue names.
3. The storage contract is changed only through issue #1, never inside a part. A change updates the contract, then the sample notes, then both interfaces.
4. An interface shows only the words in "Words on screen" below.
5. No dependency at run time, and no network request at run time.
6. No code path removes a file that has any text in it.
7. A part that changes behaviour updates its specification document in the same pull request.

## The storage contract (version 1)

The contract between the two interfaces. Part #2 moves this section into `packages/note-format/README.md`, which then becomes the only copy; this section becomes a link.

### Folder

```
Notoak/                      the notes folder
├── 20261130-101502-114.txt  a note
└── archive/                 archived notes; the name is lower case, exactly
    └── 20261128-173045-902.txt
```

### Files

- A note is one file directly inside the notes folder with the extension `.txt`. An archived note is one such file directly inside `archive`. Every other sub-folder and file is ignored. A file larger than 1 MB is ignored.
- Encoding is UTF-8. A byte-order mark at the start is dropped when reading and never written.
- A new note's name is its creation time in local time, to the millisecond: `YYYYMMDD-HHMMSS-mmm.txt`. If that name exists, add one millisecond until it is free. The name never changes afterwards, including when the note is archived or restored.
- Any `.txt` file put in the folder by another program is a note, whatever its name.

### Reading

- Line endings are turned into `\n` in memory.
- Line 1 is the title. The text is everything after line 1, with one leading empty line dropped if there is one, and trailing empty lines dropped.
- **Shown title:** the title, or, when it is empty, the first non-empty line of the text.
- A file whose title and text are both empty or only spaces is **not a note**.

### Writing

- Title, an empty line, the text, one final line ending.
- An existing file keeps the kind of line ending it had (Windows endings if it contained any). A new file uses `\n`.
- An empty note is never created.
- An interface writes a file only when the user changed that note.

### Order and search

- Newest first by the file's modified time; equal times are ordered by file name, later name first.
- A note matches a search when the search text appears in its title or text. Both sides are compared in lower case and in the same Unicode form (NFC). Archived notes are not searched.

### Conflict handling

- **Claude Code panel:** it keeps the title and text it loaded. Before saving an edit it reads the file again. If the file is missing, or its title or text differ from what was loaded, it does not overwrite: it saves the user's version as a new note and shows the "changed elsewhere" message. No timestamps and no hashes are used.
- **VS Code:** the note is an editor document. If its file changed on disk while it has unsaved typing, the editor asks before overwriting.

### Archive and restore

- **VS Code archive:** move the file into `archive`. If a file of that name is already there, the name moves on one millisecond until it is free.
- **VS Code restore:** move it back, by the same rule.
- **Claude Code panel archive:** the mod API cannot move or remove a file, so, in this order, stopping at the first failure:
  1. write the note into `archive` under the same name, or the next free name;
  2. read that file back and confirm its title and text match;
  3. write the original as empty.

  A failure after step 1 leaves the note in both places, never in neither.
- **Cleanup:** an empty file is not a note. Whenever the VS Code extension loads the folder, it removes files that are zero bytes long, carry a Notoak-style name, and were last changed more than one minute ago. The wait keeps it away from a file that is still being written. Nothing else is ever removed.

### Error handling

- A file that cannot be read is skipped; the rest of the list still loads.
- A folder that does not exist is created by the first save. If it cannot be created or written, the "cannot save" message is shown and the user's text stays where it was.
- A failed archive or restore changes nothing and shows the same message.

### Compatibility between the interfaces

- Both must produce exactly what the shared `expected.json` says for the shared sample notes.
- An interface ignores what it does not understand and never rewrites a file it did not change.
- A file in an encoding other than UTF-8 may show wrong characters; this is a stated limit, not handled in version 1.

## Repository structure

```
notoak/
├── apps/
│   ├── claude-code/                    #3   the Claude Code mod; this folder is the plugin
│   │   ├── .claude-plugin/plugin.json       name, version, description, author, the folder setting, the types file
│   │   ├── hooks/
│   │   │   ├── hooks.json                   { "modules": ["./register.tsx"] }
│   │   │   ├── register.tsx                 the pane, the command and the file calls
│   │   │   └── notes.ts                     the storage contract as plain functions; uses no `$`
│   │   ├── types/index.d.ts                 the values the pane keeps for the session
│   │   └── tests/notoak.test.ts             the pane's behaviour, run by `claude plugin test`
│   └── vscode/                         #4   the VS Code extension; this folder is the package
│       ├── package.json                     manifest: activity-bar container, two views, commands, setting
│       ├── tsconfig.json
│       ├── esbuild.mjs                      one bundle
│       ├── .vscodeignore
│       ├── LICENSE                     #5   a copy; the packaging tool needs it inside the package
│       ├── README.md                   #5   the store listing
│       ├── CHANGELOG.md                #5
│       ├── icon.png                    #5   the store icon
│       ├── media/notoak.svg                 the activity-bar icon, one colour
│       ├── src/
│       │   ├── extension.ts                 start-up: registers the views, commands and setting
│       │   ├── format.ts                    the storage contract as plain functions; no `vscode`, no `fs`
│       │   ├── notes.ts                     file operations with Node's `fs/promises`
│       │   ├── tree.ts                      the Notes and Archived Notes lists
│       │   └── autosave.ts                  saves an open note after typing stops
│       └── test/notes.test.ts               the file operations, in a temporary folder
├── packages/
│   └── note-format/                    #2   the storage contract; a document and sample notes, no code
│       ├── README.md                        the contract, the only copy
│       └── fixtures/
│           ├── notes/                       seven sample notes and `archive/` with one more
│           └── expected.json                what each sample must produce
├── tests/
│   └── conformance.test.ts             #3   runs both format modules against the fixtures (#4 adds the second)
├── docs/                                    these six documents
├── .claude-plugin/marketplace.json     #5   lets the repository be added as a plugin source
├── .github/workflows/check.yml         #3   format, lint, typecheck and tests on every pull request
├── eslint.config.mjs                   #3
├── package.json                        #2   development tools and scripts only
├── .gitattributes                      #2   keeps the sample notes byte-for-byte as written
├── .prettierignore                     #2   keeps Prettier away from the sample notes
├── .gitignore                          #2
├── LICENSE                             #2   MIT
└── README.md                           #2, grown by each part, final pass in #6
```

Where this differs from a generic layout, and why:

| Difference | Reason |
|---|---|
| `apps/claude-code` has `hooks/`, `types/` and `.claude-plugin/` instead of `src/`, and no `package.json` | Claude Code fixes a plugin's layout, loads the module as written, and a mod installs no packages |
| `packages/note-format` holds a document and sample notes, not a package | Nothing is shared at run time, so there is nothing to publish or import |
| `tests/` holds one file | Each interface keeps its own tests; only the test that compares the two belongs at the root |
| A root `package.json` without workspaces | It holds the shared development tools (Prettier, ESLint, Vitest, TypeScript) and nothing else. No monorepo tool is needed for two folders |
| `.claude-plugin/marketplace.json` at the root and `LICENSE` copied into `apps/vscode` | Required by the two packaging systems |

Each interface builds and tests on its own: `claude plugin validate` and `claude plugin test` in `apps/claude-code`; `npm run check` in `apps/vscode`.

### What Notoak puts on a user's computer

| What | Where |
|---|---|
| The notes | The notes folder, one `.txt` file per note |
| Archived notes | The `archive` folder inside it |
| The folder setting | Each app's own settings |
| Panel text typed but not yet saved | The mod's own store in Claude Code's configuration folder, cleared when saved |

No database, no cache file, and nothing hidden in the notes folder.

## Interface and design

Each interface uses what its host already provides, so both follow every theme and add no colour, icon set or animation of their own.

### VS Code

The layout follows the Notepad example in VS Code's own design guidelines for view containers: an icon in the activity bar, and a side bar with two collapsible lists.

```
 activity bar    side bar                             editor
+-----+  NOTOAK                          ...   | app.ts | 20261130-101502-114.txt x |
| [ ] |  v NOTES                   + search r  | 1  Standup points                  |
| [ ] |     [=] Standup points                 | 2                                  |
| [ ] |     [=] Redis commands                 | 3  - finish the login fix          |
| [N] |     [=] Ideas                          | 4  - ask about the deploy          |
+-----+  v ARCHIVED NOTES                      |                                    |
            [=] Old ideas                      |                                    |
            [=] Last sprint                    |                                    |
```

- **Activity bar:** Notoak's own icon, `[N]` above.
- **Notes:** one row per note showing its shown title, newest first. Title-bar buttons: New Note, Search Notes, Refresh. A row's action: Archive.
- **Archived Notes:** one row per archived note. A row's action: Restore.
- **The `...` menu** shows and hides each list. It is VS Code's own.
- **Opening a note:** selecting a row opens that note's file in an editor tab. The first line is the title.
- **Search Notes** opens the editor's own quick-pick box over the notes, matching title and text.

### Claude Code

```
NOTOAK                        [ Search notes ]
+------------------------------------------+
| Title                                    |
| Take a note…                             |
+------------------------------------------+
  Standup points
    - finish the login fix
    - ask about the deploy
  Redis commands
    SET key value EX 60
```

- The quick box is on top. Each note below shows its shown title and up to three lines of text.
- Choosing a note loads it into the quick box, with **Archive** beside it.
- The panel does not list archived notes.

### Words on screen

Every string a user can see. An interface never invents its own.

| Where | Words |
|---|---|
| Name of the side-bar container and of the pane | Notoak |
| VS Code lists | Notes · Archived Notes |
| VS Code commands and title-bar buttons | Notoak: New Note · Notoak: Search Notes · Notoak: Refresh |
| VS Code row actions | Archive · Restore |
| VS Code setting `notoak.folder`, and the panel's `folder` setting | Folder where Notoak keeps your notes. Leave empty to use the Notoak folder in your home folder. |
| Claude Code command | `/note` — Open the Notoak notes panel. |
| After archiving | Note archived |
| After restoring | Note restored |
| Search box, empty | Search notes |
| No notes yet | No notes yet. Notes are kept in <folder>. |
| Nothing archived | No archived notes. |
| Panel: title field, empty | Title |
| Panel: note field, empty | Take a note… |
| Panel: the Enter hint on a field | save |
| Panel: after a save | Saved |
| Panel: search finds nothing | No notes match “<search text>”. |
| Panel: the pane cannot be shown | Notoak could not open its panel here. |
| Cannot save | Notoak could not save to <folder>. Check that the folder exists and that you can write to it. |
| Panel: changed elsewhere | This note changed somewhere else. Your version was saved as a new note. |

### States every interface handles

No notes; notes present; nothing archived; search with results; search with none; the folder missing or not writable; a note changed or removed elsewhere while open.

## Privacy and security

- **Local only.** Notes are files in a local folder. Notoak never uploads them, has no account and collects nothing.
- **Cloud drives are the user's choice.** If the user puts the folder inside a cloud-drive folder, that provider syncs it. Notoak plays no part in that and makes no promise about it.
- **No network at run time.** Neither interface's code makes a network request. Installing, updating and publishing use the network through the stores and GitHub.
- **Claude Code and the model.** The panel and its command start no model turn, register no tool and change nothing the model is told. A command's reply is read by the model by default, so the reply to `/note` is marked as display-only and never contains note text.
- **What is not promised.** Claude Code can read any file it is allowed to read. If the user asks about a note, or keeps the notes folder inside a project, the agent can read notes like any other file. The default folder is outside every project for this reason.
- **A mod runs with the user's own access.** Claude Code's documentation is plain that a mod is not sandboxed: it can read and write files, start processes, make network requests and see prompts and tool calls. Notoak's mod uses only reading, writing and listing files in the notes folder, drawing its pane, its one command, its session state, its own store, its one setting, and the home-folder environment variable. Part #3 proves this from the validator's report of the calls the module makes.
- **VS Code.** The extension shows no custom page, so nothing can run a note's content.

## Acceptance criteria

- [ ] Issues #2 to #6 are closed.
- [ ] The root conformance test passes for both format modules against the shared sample notes.
- [ ] A note written in either interface appears in the other with the same shown title, text and position.
- [ ] Every row of "Protecting notes from loss" was tried and ended with the text in a file.
- [ ] A search of the code finds no call that removes a file, other than the cleanup of zero-length files.
- [ ] Every string a user sees is in "Words on screen".
- [ ] Neither interface makes a network request at run time, and the Claude Code panel starts no model turn.
- [ ] The repository matches "Repository structure".
- [ ] **No private information** in files, commit messages or issue text: no person's name other than the agreed author and credits, no employer or client name, no private project name, no local path, and no real note. Names of the platforms Notoak runs on or is published through, such as Claude Code, VS Code, Cursor, Open VSX and GitHub, are expected.

## Out of scope

- Formatting, tick-box checklists, images and attachments.
- Lists that continue when Enter is pressed. The editor does not do this for plain text; it is the first candidate after version 1.
- Deleting a note for good from inside Notoak.
- Restoring a note from the Claude Code panel.
- Folders, labels, colours, pinning and reminders.
- Sync between computers by Notoak itself.
- VS Code for the Web, and ordinary Claude chat.
- Notes kept inside a project folder as a feature.
- Good performance beyond about a thousand notes.

## Known limits of version 1

- In VS Code a note's tab is labelled with its file name, a date and time, not its title. The list shows the title.
- A person who uses only the Claude Code panel is left with an empty file for each archived note, until the VS Code extension is run on the folder or the files are removed by hand.
- The Claude Code pane shows in the terminal, in local sessions of the desktop app's Code tab, and in the VS Code chat panel. It does not show in remote sessions of the desktop app.

## To verify by hand while building

Each is answered in a comment on the issue named, before that issue's pull request merges.

| # | Question | Issue |
|---|---|---|
| 1 | Does the text a user types after a slash command reach the model? (A reply can be hidden; the typed line is not documented.) | #3 |
| 2 | Is a mod's file write all-or-nothing, or can a crash leave half a file? | #3 |
| 3 | How does a several-line text field behave in the desktop app: the newline key, scrolling, non-English input? | #3 |
| 4 | Does the `directory` type of setting show a folder picker in the configuration panel, and what does it return for an empty value? | #3 |
| 5 | Does a new, unsaved document that already has a file path save to that path without a dialog, in VS Code and in Cursor? | #4 |
| 6 | Does the editor's backup of unsaved files restore such a document after the window is closed? | #4 |
| 7 | When a note changed on disk while it has unsaved typing, does a save asked for by the extension ask the user rather than overwrite? | #4 |
| 8 | Do the quick-pick options that match on a row's description and detail behave as needed for searching note text? | #4 |
| 9 | The lowest VS Code version Cursor is built on, for the extension's `engines` field. It must be at least 1.74, the first version that starts an extension when its view opens. | #4 |
| 10 | A default keyboard shortcut that is unused on a clean VS Code and Cursor, on Windows and macOS | #4 |
| 11 | Do file-change events arrive for a folder inside a cloud-drive folder? | #4 |
| 12 | Does each store accept the name "Notoak"? | #5 |
| 13 | How the VS Code Marketplace now authenticates a publisher. Its documentation says the personal access tokens used until now are retired on 1 December 2026. | #5 |
| 14 | Open VSX: the steps to claim a namespace and sign its publisher agreement | #5 |

## What was verified, and where

So that nothing above rests on a guess:

| Checked | Source |
|---|---|
| Mod versions and surfaces; the plugin manifest and its settings; the module's sandbox; the full list of `$.fs` calls; `$.store` surviving a restart; the text field's rows, change and submit events; a command's reply being read by the model unless hidden; the test and validate commands; a plugin source in a sub-folder and in a private repository; the desktop install steps; what a mod can access | Claude Code's official documentation for plugins and mods, and the API types shipped with Claude Code 2.1.330 |
| The activity-bar container and its icon; title-bar and row buttons; an extension that runs on the user's own machine; a new document with a file path; watching a folder outside the workspace; automatic start when a view opens; a machine-scoped setting; publisher, licence, icon and image rules for publishing | The official VS Code extension documentation |
| The name | Searches of the VS Code Marketplace, Open VSX and GitHub on 2026-11-30 |

Not confirmed from documentation, and therefore in the table above: questions 1 to 14.
