# Notoak 0.2 part 7: README in the new shape, version 0.2.0 and release check

**Issue:** [#30](https://github.com/mdadnanengg/notoak/issues/30) · **Priority:** medium · **Blocked by:** #26, #29 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 5:** starts when #26 and #29 are merged.

## Summary

The upgrade is described and checked as a whole. The README is rewritten in a shorter shape that says plainly what Notoak does today and what it does not do yet, the privacy text is made true for sync, both packages get version 0.2.0, and the whole tool is tried once more against every promise it makes. Nothing is published here.

## Current behavior

- The README is ordered as: pictures, install, storage, privacy, a "does not do" list, known limits, first days of use (`README.md`).
- It says "Notoak never uploads them" and "While running, Notoak makes no network request" (`README.md:136-138`) and lists folders and sync under what Notoak does not do (`README.md:151-152`). After #29 these are wrong for a person who turns sync on.
- Both packages say 0.1.0 (`apps/vscode/package.json`, `apps/claude-code/.claude-plugin/plugin.json`).

## Expected behavior

**README, in this order**

1. The name, one line saying what it is, and the two install links.
2. **What it does today:** a short list. Plain text notes you own; folders; search and Recent; the Claude Code panel beside the conversation; opt-in Git sync that stores no password; archive instead of delete.
3. **What it does not do yet:** the out-of-scope list of the tracker in a person's words, and the needs of sync: Git 2.39 or later, `gh` only for creating a repository, not in VS Code for the Web, not from the Claude Code panel.
4. **Getting started:** three or four steps for each interface, then how to turn sync on.
5. **How your notes are stored:** shortened, with the link to the storage contract.
6. **Privacy,** rewritten:
   - Sync is off until you turn it on. While it is off, Notoak starts no `git` and makes no network request.
   - While it is on, your notes are uploaded to the repository you chose, by the `git` on your computer with its own sign-in. Notoak stores no password and no token, and its own code makes no network request.
   - Notoak creates private repositories only and pauses sync if the repository is public. On a host where it cannot check, it says so.
   - A note deleted by hand on one computer is removed on the others; its text stays in the repository's history.
   - The lines about Claude Code, the mod's access and the cloud-drive folder stay.
7. **What Notoak cannot promise:** the version 0.1 list, plus what sync cannot promise.
8. **Development:** the commands to build, check and test.
9. **Thanks** and **Licence.**

The pictures of the two interfaces are redrawn with folders and kept near the top. The known limit that the upgrade removed, the tab labelled with a date, is reworded: it now holds only until a note's tab is first closed.

**Thanks line.** One line under Thanks. The owner supplies the name and the wording, and it is added only after that person has agreed. Until then the section is left out, and this is the one criterion that may stay open at the owner's word.

**Listing and versions**

- `apps/vscode/README.md` follows the same shape for the VS Code side, and `apps/vscode/CHANGELOG.md` gets a 0.2.0 entry.
- Both packages become 0.2.0. Keywords gain `git` and `sync`.
- The two listing screenshots are taken again with folders and the status bar item.

**Release check.** Each item is tried and its result recorded in a comment on this issue:

- Every row of "Protecting notes from loss" in the version 0.1 tracker document, with folders and with sync on.
- Two notes folders syncing through one private repository for a day of real notes, with both interfaces writing.
- An upgrade from 0.1.0: a flat folder of date-named notes opens, lists, searches and archives as before; notes are renamed only when their tab closes.
- The acceptance criteria of the tracker.
- The private-information sweep of version 0.1, on the files, the commit messages and the issue text of this upgrade.
- `npm run check`, `claude plugin validate . --strict` and `claude plugin test` on the final commit.

## Scope

- `README.md`, `apps/vscode/README.md`, `apps/vscode/CHANGELOG.md`, `apps/vscode/package.json` (version, keywords), `apps/claude-code/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` (version), `apps/vscode/images/`, and the documents in `docs/`.
- Code changes only to fix what the release check finds, each as its own issue.

## Testing

The release check above. The three checks run one at a time, with at most two workers.

## Acceptance criteria

- [ ] The README has the sections above in that order, and every statement in it is true for 0.2.0.
- [ ] No sentence says Notoak never uploads notes or never uses the network without saying "while sync is off" or "Notoak's own code".
- [ ] "What it does not do yet" names every item of the tracker's out-of-scope list a person would look for.
- [ ] Both packages say 0.2.0 and the changelog lists what changed.
- [ ] The packaged extension installs in a clean VS Code profile over 0.1.0 and keeps every existing note.
- [ ] Every item of the release check has a recorded result, and nothing that can lose a note is left open.
- [ ] The private-information sweep finds nothing.
- [ ] The thanks line is present with the owner's wording, or the owner has said to release without it.
- [ ] Nothing was published to a store by this part.

## Out of scope

- Publishing 0.2.0 to the VS Code Marketplace and Open VSX: the owner's own decision, with the existing workflow started by hand.
- Announcing the release anywhere.
- New features found wanting during the check; each becomes its own issue.

## As built

Decided while building:

- **README order** follows the list above. The 0.1 section "What the first days of use taught" is gone: it described the use of 0.1, and 0.2 has not had days of use yet. The "Known limits" of 0.1 are kept inside "What it does not do yet", reworded for 0.2.
- **File names, reworded limit.** A note's file is named from its title once, when its last tab closes in VS Code; notes made in the Claude Code panel keep date names until opened and closed in VS Code. A replaced preview tab counts as closed, and reopening a closed tab after the rename opens the old, empty address. The README says all three.
- **Start-up.** The extension starts with VS Code (`onStartupFinished`) for everyone, also with sync off; while off it starts no `git` or `gh` process. The README says so under "Known limits" and the changelog under 0.2.0.
- **Search order** relies on a quick-pick switch that is outside VS Code's official API; the README says an editor that refuses it uses its own order.
- **Thanks line (owner's decision, 2026-12-12, quoted):** "Leave it out for now". The README has no Thanks section and names no person or other project. That is the owner saying to release without it.
- **Pictures.** The owner chose to keep the two listing images as they are and describe them truthfully: they show the Notes and Archived Notes lists. They are not retaken, so they show no folders, no Recent list and no status bar item (the status bar item appears only with a real repository). The listing README says what they show.
- **Versions.** `apps/vscode/package.json` and `apps/claude-code/.claude-plugin/plugin.json` say 0.2.0. `.claude-plugin/marketplace.json` has no version field, so it is unchanged. The keywords gained `git` and `sync`.
- **Privacy text** says "while sync is off" and "Notoak's own code" wherever it speaks of the network, and says what git does while sync is on. The hourly re-check of visibility is stated, so the README does not claim a repository made public is noticed at once.
- **`npm test`** in the root `package.json` runs `--maxWorkers=50%`, which is six workers on the owner's computer. The release check ran each part on one worker instead. The script is not changed here (out of scope).

## Release check

Run on 2026-12-15, on this part's changes over commit `105b0f1` (`main` with #37, #40 and #41 merged). Earlier runs: 2026-12-12, before #37, 259 tests; 2026-12-14, after #37, 276 tests. Windows 11, Node v22.23.2, Git 2.56.1, VS Code 1.150.0 (command line only, never started), gh 2.101.0. "By hand" means someone using VS Code or a real repository; nothing marked so was done.

| Item | Result | How |
|---|---|---|
| `npm run check` | Pass | Its parts run one at a time on one worker: `prettier --check`, `eslint .`, the type check, `tsc` and the build of the extension, then `vitest run --exclude "apps/claude-code/**" --maxWorkers=1`: 7 files, 295 of 295 tests |
| `claude plugin validate . --strict` | Pass | `@anthropic-ai/claude-code@2.1.330`, the version the check workflow pins (the `claude` command on this computer fails with `CommandNotFound`) |
| `claude plugin test apps/claude-code` | 77 pass, 0 fail | Same version |
| Packaged extension over 0.1.0 | Installs; not started | `vsce package` gives `notoak-0.2.0.vsix` (9 files, 29.26 KB); in a clean profile and extensions folder, `code --install-extension` of the 0.1.0 file and then of the 0.2.0 file ends with `mdadnanengg.notoak@0.2.0`. The install writes only to the extensions folder, never to the notes folder. VS Code was never started, so "keeps every existing note" was not tried in a running window |
| Flat folder of date-named notes | Pass in a test copy of VS Code | Since #50, editor check 8: VS Code starts on a flat folder as 0.1 left it (two date names, one titled name, an empty file five minutes old) and every note file stays as it was; only the empty file is removed. Editor checks 2 to 4 rename notes on tab close. The conformance test and the notes tests read, list, search and archive a flat folder as before |
| Search of the code for removals | Pass | The only calls are the cleanup of old zero-length files (`unlink`), removing an empty folder (`rmdir`, which fails on a folder with anything in it) and, in sync, removing its own lock file `.git/notoak.lock`. Beyond the code's own calls, with sync on, a run also starts `git restore`, which removes a note here when the other computer removed it. Since #46 a renamed or moved note's file is first linked to its new name and then loses its old name (`unlink`), so its text is never removed. The panel has none |
| A public repository pauses sync | Pass by tests | After #37: once the answer was public, only a private answer ends the pause, and a check that fails does not, in a run and at setup (`apps/vscode/test/syncui.test.ts`, ten tests on public, private and failed answers, with a stand-in for `gh`). Not tried with a real repository. Two rare timing cases are left as they are (one is #39); the README names them |
| Search of the code for network, password and token | Pass | No `fetch`, `http`, `https`, `net`, `tls` or web-socket use in `apps/vscode/src` or `apps/claude-code/hooks`; the only processes are `git` and `gh` through `execFile`; the only hits for password and token words are the refusal of an address with a sign-in in it, git's own sign-in messages and comments. Since #37 an `https://` address with anything before an `@` is refused before it is stored or given to git (tests in `pure.test.ts`, `engine.test.ts` and `syncui.test.ts`, with made-up values) |
| Sync off starts no process | Pass by tests | `nothing is loaded or started before Set Up Sync, nor after Turn Off Sync`, a test in `apps/vscode/test/syncui.test.ts`. Since #50, editor check 9 in a test copy of VS Code: through checks 1 to 8 with sync off no `.git` folder appears and the repository gets no commit, and after Turn Off Sync a saved note makes no commit in the next 8 seconds. Since #41 the tests with two windows on one notes folder show that Turn Off Sync in one stops the other from its next trigger, with no engine call and no process. One narrow gap remains, named in `docs/16-sync-in-vscode.md` and the README: a visibility answer written in one window in the instant before another window's Turn Off arrives can write "on" back. Not tried with two VS Code windows |
| Two folders on one repository | Engine only | The engine tests and the seeded random test run two or more folders against a real bare repository on Git 2.56.1: both end equal and no typed line is lost. Since #40 the test helper fails any sync test that leaves a line of seven or more `<`, `=` or `>` signs in a note, the random test included, and the moves on both sides are tests of their own. Both interfaces writing for a day was not done |
| "Protecting notes from loss", rows 4, 6, 7 and the panel half of row 8 (panel's unsaved text, two notes at the same instant, archive, a missing or unwritable folder) | Pass by tests | The panel's tests (unsaved text kept and shown again, archive copies then checks then empties, a failed save keeps the typed text) and the notes tests (`two names asked for in the same millisecond differ`, a name in use is never overwritten). The panel's folder tests cover reading and archiving in sub-folders; with sync on, the engine tests cover writes that a run must not overwrite |
| "Protecting notes from loss", rows 1 and 2 (autosave while typing, closing a tab) | Pass in a test copy of VS Code | Since #50, editor checks 1 to 3: typing in a note two folders deep is saved within seconds with no save command; a saved new note's tab closes into one file named after its title. A tab closed with unsaved typing makes VS Code ask first; the test copy answers Don't Save, the typing is dropped and the note is named after the title it was saved with. Notoak's own rule that a note with unsaved typing is not renamed is therefore not reached by an ordinary close; Save and Cancel were not tried |
| "Protecting notes from loss", row 3 and the VS Code halves of rows 5 and 8 (reloading the window, the editor asking before it overwrites, the message when the folder is missing or cannot be written) | **Not tried** | Rows 3 and 5 are mostly VS Code's own behaviour and row 8 is the extension's saving code; all need a person using VS Code |
| `npm run test:editor` (#50) | 9 of 9 pass | Added on 2026-12-17; run on Windows 11 with VS Code 1.151.0, and by the check workflow on Linux under a virtual display. Notoak from `apps/vscode` in a test copy of VS Code with its own temporary profile, extensions folder and notes folder. The checks drive VS Code through its extension API and read the files: autosave, naming on tab close (also two notes with one title), Move to Folder…, Archive and Restore, Remove Folder on a folder with a note, tabs of a note removed by another program, start-up on a 0.1 folder, and sync against a local bare repository, where a save reaches the repository with no command. Quick picks, the address box and the Continue question are answered by the test standing in for them; drag and drop, the wording of messages, two windows and a real GitHub repository stay with the hand try. Each check was seen to fail against a deliberate break of the code it covers |
| Tracker acceptance criteria | See the list below | |
| Private-information sweep | Pass | Files tracked in the repository (including the sample notes), all 25 commit messages with their authors (the personal address only, no attribution line), and the text, comments and commit messages of issues #23 to #30, #37 and #39 to #42 and pull requests #31 to #36, #38, #43 and #44, and the whole diff of this part. The private-information sweep of version 0.1 was repeated on them. The only hits are the owner's name and GitHub name as author, licence holder and publisher, and example paths such as `/Users/me/Notoak` in a test |
| Nothing published | Yes | No `vsce publish`, `ovsx publish`, workflow run, release, tag or change of the repository's settings |

Tracker acceptance criteria (document 10):

- Issues #24 to #29, #37, #40 and #41 are closed; #39 and #42 stay open as known limits; #30 closes with this part's pull request, and #23 is the epic's.
- The root conformance test passes for both format modules (part of the 295 tests and 77 panel tests).
- A note written in one interface appears in the other with the same title and text: the conformance test proves it for the two format modules; not tried with both interfaces open.
- Two folders syncing to one repository end equal with no typed line lost: proved by the engine tests (above), not by hand. The conflict markers found on 2026-12-14 are fixed (#40).
- With sync off no `git` or `gh` process is started: proved by tests, for one window and, since #41, for a second window from its next trigger on.
- No call removes a file other than the cleanup and the empty-folder removal: found one more, sync's own lock file, which is not a note. Also, with sync on, a run also starts `git restore`, which removes a note here when the other computer removed it.
- No network call, and no password or token read, stored or logged: the code search above.
- "Protecting notes from loss": see the rows above.
- No private information: the sweep above.

### Faults found and fixed

Found on 2026-12-14 by checking every README sentence against the code, reproduced with a temporary test, and fixed before this part ships, each in an issue of its own:

1. **Conflict markers in notes** after one note got a different file name or folder on two computers with the same line changed: fixed by #40. Each name now keeps its own computer's text, a join with no clean text pauses with the note's name, git's guess of folder renames is off for the join, and the test helper's marker check matches seven or more signs. The same change requires Git 2.39, refuses a notes folder that is already a repository of the person's own, and counts a renamed note that keeps its title as not removed for the "many notes removed" pause.
2. **Turn Off Sync stopped one window only:** fixed by #41. Every run reads the kept state first, so other windows stop at their next trigger, and a window that was off takes sync up on its next focus. A tab on a note that a run renamed, moved or removed is closed after the run, unless it holds unsaved typing or no text.

Seven rare cases found by reading the code are tracked in #42, and two overlapping setups with different addresses in #39. The README names both as limits.

Smaller limits found by the same check, all stated in the README and not changed by #40 or #41: sync holds Notoak's own saves while a run is under way; a note closed during a run keeps its date name until a later close; a save in the instant in which a run writes the same note can be replaced; a refused upload pauses after the other computers' changes were written, though `docs/15-sync-engine.md` says a pause changes nothing; a file over 1 MB is ignored; and VS Code replaces characters of a file that is not UTF-8 once it is typed in. The storage contract says under "Cleanup" that nothing else is ever removed, which is true of the cleanup only, not of a sync run.

### Left for the owner (not done, not claimed)

By hand in VS Code, with a throwaway notes folder: drag and drop and the row menus (#25); search, the Recent list and the rename when a note's tab closes (#27); the "Protecting notes from loss" rows 1 to 3, 5 and 8 with folders; the extension installed over a real 0.1.0 in a started VS Code with notes that already exist; sync between two notes folders in two profiles on one private repository, with both interfaces writing, a change to the same line on both, network off and on; a real Create with `gh` and a throwaway private repository; the status bar item and the messages as shown; retaking the two listing images with folders, Recent and the status bar item. In a live Claude Code session: the panel with folders (#26).

Tracker questions still open or only partly answered: 1 was answered from the API types of Claude Code 2.1.341 only; 2 (dragging a row onto a folder in Cursor) was not checked; 3 was answered by reading VS Code 1.149.1's code only; 4 comes from the documentation and source of Git 2.38 and, for the 2.39 minimum, of Git 2.39 only, the engine ran only on Git 2.56.1; 5 is partly answered (no ssh test, no credential helper with its own sign-in window tried); 6 was not checked; 7 was answered with gh 2.101.0.
