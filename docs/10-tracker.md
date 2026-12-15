# Notoak 0.2: folders, search, file names and Git sync (tracking)

**Issue:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Priority:** high · **Version:** 0.2

This document is the parent specification of version 0.2. Each part has its own issue and its own document in `docs/`. **The documents are the source of truth; an issue's checklist is a copy made when it was filed.** Version 0.1 is specified in [00-tracker.md](00-tracker.md) and the documents after it.

## Summary

Version 0.1 keeps notes as plain `.txt` files in one flat folder on one computer. Version 0.2 is a major upgrade of the VS Code extension, with a small change to the Claude Code panel:

- **Folders** for notes in the VS Code side bar.
- **Better finding:** ranked search with an excerpt, and a Recent list.
- **Readable file names:** a note's file is named after its title, once.
- **Git sync, opt-in:** the notes folder syncs to a private repository through the `git` already on the computer. Off by default.
- **A new README** that says what Notoak does today and what it does not do yet.

Notes stay plain `.txt` files that the person owns. Nothing becomes a custom page, and no run-time dependency is added.

## Decisions (already made, don't reopen)

| Topic | Decision |
|---|---|
| What a note is | Unchanged: a title and plain text in a `.txt` file. No formatting, no custom page, no rich editor. |
| Where the work is | The VS Code extension. The Claude Code panel changes only so that it lists the notes of every folder. |
| Folders | Real sub-folders of the notes folder, any depth. `archive` at the top and every folder whose name starts with a dot are not note folders. |
| Folders in the panel | The panel shows notes from every folder with the folder's name on the card. New panel notes go to the top folder. Creating, renaming and removing folders, and moving notes, are VS Code only. |
| Archive with folders | An archived note keeps its folder path inside `archive`, so Restore puts it back where it was and makes the folder again if it is gone. |
| File names | Named once from the title: when a note's tab closes in VS Code and its file still has a date name, the file is renamed to the title. It is never renamed again. Notes made in the panel keep the date name until they are opened and closed in VS Code. |
| Search | Still the editor's quick-pick box. Title matches come before text matches; a text match shows the matching line. |
| Recent | A third list in the side bar: the ten most recently changed notes of all folders. No stored state. |
| Sync engine | The person's installed `git`, started as a child process. Notoak stores no password and no token; whatever sign-in git already has is used. Git 2.39 or later (2.38 until #40). |
| Creating a repository | GitHub only, with the `gh` command, always private. Any other host: connect an existing repository by its address. |
| When it syncs | Automatically: 5 seconds after a note is saved, when the window gets focus, every 5 minutes, and at start-up. Notoak: Sync Now does it at once. |
| Same lines changed on two computers | Both versions are kept. This computer's stays; the other is saved beside it as a second note. Nothing is merged by guessing and no conflict marker is ever written into a note. |
| Public repository | Sync pauses and says why. It continues when the repository is private again. The check uses `gh`; where it cannot be made, Notoak warns once at setup. |
| When something is wrong | Sync pauses, keeps every file and says in plain words what happened and what fixes it. It never guesses. |
| Deleting | Notoak's own code still removes no file that has text. With sync on, a note deleted by hand on one computer is removed on the others by git; its text stays in the repository's history. An arriving change that removes many notes pauses sync first. |
| Network | Notoak's own code still makes no network request. With sync on, `git` and `gh` talk to the host. With sync off, Notoak starts neither. |
| What is synced | Note files only, as the storage contract defines them. Any other file in the folder is neither uploaded nor removed. |
| Sync and the panel | The panel does not sync. Notes it writes are synced the next time VS Code runs. |
| Dependencies | None at run time, as before. Sync uses Node's own `child_process`. |
| Credit | The README gets one thanks line. The owner supplies the name and the wording, and it is added only after that person agrees. |
| Publishing | Version 0.2.0 is prepared and checked here. Publishing it to the stores is the owner's own later decision. |

## Sub-issues

| # | Part | Priority | Blocked by | Specification |
|---|---|---|---|---|
| #24 | Storage contract version 2, sample notes and both format modules | high | none | [11-storage-contract.md](11-storage-contract.md) |
| #25 | VS Code: folders in the side bar | medium | #24 | [12-vscode-folders.md](12-vscode-folders.md) |
| #26 | Claude Code panel: notes from every folder | medium | #24 | [13-claude-panel-folders.md](13-claude-panel-folders.md) |
| #27 | VS Code: ranked search, the Recent list and file names from titles | medium | #25 | [14-search-recent-file-names.md](14-search-recent-file-names.md) |
| #28 | Sync engine on the installed git, tested against real git | high | #24 | [15-sync-engine.md](15-sync-engine.md) |
| #29 | VS Code: sync setup, automatic timing, status bar and messages | high | #27, #28 | [16-sync-in-vscode.md](16-sync-in-vscode.md) |
| #30 | README in the new shape, version 0.2.0 and release check | medium | #26, #29 | [17-readme-and-release.md](17-readme-and-release.md) |

## Build order

| Wave | Parts | Starts when | Why |
|---|---|---|---|
| 1 | #24 | Now | Every other part is built against the contract and the sample notes |
| 2 | #25, #26, #28 | #24 is merged | They touch different files: the extension's lists, the panel, and a new `sync` folder |
| 3 | #27 | #25 is merged | It edits the same extension files as #25 |
| 4 | #29 | #27 and #28 are merged | It joins the engine to the extension's start-up file and manifest |
| 5 | #30 | #26 and #29 are merged | It describes and checks the whole upgrade |

## Rules every part follows

1. One branch and one pull request per issue; the pull request closes its issue.
2. Stay inside the files your issue names.
3. The storage contract is changed only in #24. A later part that finds it wrong says so on this tracker; the fix updates the contract, then the sample notes, then both interfaces.
4. An interface shows only the words in "Words on screen" of version 0.1 and in the Design section of the part that adds a string.
5. No dependency at run time. Notoak's own code makes no network request.
6. No Notoak code path removes a file that has any text in it.
7. With sync off, no `git` or `gh` process is started, ever.
8. A sync run never writes a conflict marker into a note and never drops a line that either computer typed.
9. A part that changes behaviour updates its specification document in `docs/` in the same pull request.
10. Each new specification document is written by #24 from these issues; the documents are then the source of truth.

## Interface and design

Everything is built from what VS Code already provides: tree views, the quick-pick box, input boxes, messages and one status bar item. No custom page.

```
 NOTOAK                                          ...
 v RECENT
     [=] Standup points
     [=] App names                           ideas
 v NOTES                       + [F] search r
     > [F] work
     v [F] ideas
         [=] App names
     [=] Standup points
     [=] Standup points                from laptop
 v ARCHIVED NOTES
     [=] Old ideas
     [=] Last sprint                          work

 status bar:   Notoak: synced
```

- **Notes** is a tree: folders first, by name, then notes, most recently changed first.
- **Recent** and **Archived Notes** are flat; a note that is not in the top folder shows its folder to the right.
- A second version kept by sync shows `from <device>` to the right.
- The status bar item is shown only while sync is on.

The exact strings of each part are in that part's Design section.

## Acceptance criteria

- [ ] Issues #24 to #30 are closed.
- [ ] The root conformance test passes for both format modules against the version 2 sample notes.
- [ ] A note written in either interface, in any folder, appears in the other with the same shown title and text.
- [ ] Two folders that sync to one repository end with the same notes after edits on both, and every line typed on either side is in some file.
- [ ] With sync off, no `git` or `gh` process is started (proved by a test).
- [ ] A search of the code finds no call that removes a file, other than the cleanup of zero-length files and the removal of an empty folder.
- [ ] Notoak's own code contains no network call, and no password or token is read, stored or logged.
- [ ] Every row of "Protecting notes from loss" in the version 0.1 tracker document still holds, tried again with folders and with sync on.
- [ ] No private information in files, commit messages or issue text, as in version 0.1.

## Out of scope

- Formatting, a rich editor, tick-box checklists, images and attachments.
- Links between notes, labels, colours, pinning and reminders.
- Moving a folder into another folder, and moving several notes at once.
- Creating a repository on a host other than GitHub.
- Sync from the Claude Code panel, and sync in VS Code for the Web.
- Syncing empty folders. A folder reaches another computer when it holds a note.
- A screen to compare or join two kept versions. The person edits the two notes.
- Cleaning up or shortening the repository's history.
- Real-time work by two people on one note.
- Publishing 0.2.0 to the stores.

## To verify by hand while building

Each is answered in a comment on the issue named, before that issue's pull request merges.

| # | Question | Issue |
|---|---|---|
| 1 | Does the mod's file write create missing parent folders? If not, the panel archives into the top of `archive`. **Answer:** yes, as far as the documentation goes: the API types shipped with Claude Code 2.1.341 say `$.fs.write` creates the file "and its directories as needed". Not tried in a live session, and the text was not found in 2.1.330. | #26 |
| 2 | Is dragging a row onto a folder available in a tree view in Cursor, at the VS Code version it is built on? | #25 |
| 3 | Does a closed tab's event carry the address of both a plain file tab and a new note's first tab? | #27 |
| 4 | On Git 2.38 itself, does `git merge-tree --write-tree` report the clashing files in the form the engine reads? If not, the stated lowest version is the lowest one tested. | #28 |
| 5 | With terminal prompts turned off, does a credential helper that opens its own sign-in window still work, and does a missing sign-in fail quickly? | #28 |
| 6 | When sync changes the file of an open note: is a note without unsaved typing reloaded, and does one with unsaved typing ask before overwriting? | #29 |
| 7 | What does `gh repo view` return for a repository on a host it is not signed in to? That case must end as "cannot check", not as "private". | #29 |

## What was verified, and where

| Checked | Source |
|---|---|
| `git merge-tree --write-tree` exists | `git merge-tree -h` on Git 2.56.1, 2026-12-11 |
| `gh repo create` takes `--private`, `--source` and `--push`; `gh repo view --json` offers `visibility` | The commands' own help on gh 2.101.0, 2026-12-11 |
| A mod's folder listing tells files from folders | The panel's own listing code, which already skips entries that are not files |

Not confirmed, and therefore in the table above: questions 1 to 6; question 7 is answered below.

Question 2 was not checked while building #25: Cursor is not installed on the computer it was built on, so whether dragging a row onto a folder works in Cursor is still unknown. Moving a note with Move to Folder… does not depend on it.

Question 3, checked while building #27 only by reading the extension host code of VS Code 1.149.1, not by closing tabs by hand: a closed tab's event gives the tab as it was, and its input is rebuilt from the address the workbench sent, for an editor of text whatever the address's scheme. So both a plain file tab and a new note's first tab (`notoak:` address) should arrive as text tabs with their address. Cursor is not installed, so it was not read there.

Question 4, checked while building #28 only from Git 2.38.0's documentation and source (`builtin/merge-tree.c`): `merge-tree --write-tree -z --no-messages` and `--allow-unrelated-histories` exist there, and the output is the form the engine reads (the tree, then `mode object stage<TAB>path` for each clashing file, each ending in NUL; exit code 1 on a clash). The engine was run only on Git 2.56.1; no 2.38 binary was tried, so 2.38 stays the stated lowest version without having been run. Since #40 the engine also reads merge-tree's messages, whose `-z` records with a conflict type start in Git 2.39.0 (Git 2.38's are free text), so the lowest version is 2.39, again checked from the documentation only.

Question 5, checked while building #28: with terminal prompts off and no credential helper, a missing sign-in fails at once and pauses with the sign-in reason (tested against a local server answering 401; a token in the address never reaches the message). ssh is started with `-o BatchMode=yes`, so it fails at once instead of asking, but no ssh test was run. A credential helper that opens its own sign-in window was not tried, so whether it still works with prompts off is unknown.

Question 6 was not checked while building #29. Notoak adds nothing of its own here: the editor reloads or keeps an open note by itself, and Notoak holds its own saves while a run may write. Whether a note without unsaved typing is reloaded, and whether one with unsaved typing asks before overwriting, was not tried in VS Code, so it stays open until it is tried by hand.

Question 7, checked while building #29 with gh 2.101.0 on 2026-12-12: with no sign-in (an empty gh settings folder and no token), `gh repo view --json visibility -- github.com/<owner>/<name>` prints "To get started with GitHub CLI, please run: gh auth login" and ends with exit code 4, giving no visibility; Notoak takes any exit code other than 0 as "cannot check". For a host that is not GitHub (tried with `notoak.invalid`), gh tries to connect to that host and ends with exit code 1. Notoak never asks gh about a host other than `github.com`: such an address is "cannot check" without starting gh.

## Open questions

- ~~The name and wording of the thanks line, and that person's agreement (#30).~~ Answered 2026-12-12: the owner said "Leave it out for now"; the README has no Thanks section.
- Whether 0.2.0 is published as soon as the release check passes, or after some days of use.
