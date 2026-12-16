# Notoak 0.2 part 6: VS Code sync setup, automatic timing, status bar and messages

**Issue:** [#29](https://github.com/mdadnanengg/notoak/issues/29) · **Priority:** high · **Blocked by:** #27, #28 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 4:** starts when #27 and #28 are merged.

## Summary

The part of sync a person sees. One command sets sync up, after which notes sync by themselves; a status bar item says how it is going; and every problem is a message that says what happened and what fixes it. Sync is off until the person turns it on.

## Current behavior

The extension has five commands and one setting, none about sync (`apps/vscode/package.json`), and starts no process. The sync engine from #28 exists but nothing calls it.

## Expected behavior

**Set Up Sync** (a command, and the status bar item's menu)

1. Checks: git is installed and 2.39 or later; the notes folder is not inside another repository, and is not already a Git repository with commits that Notoak did not set up. If the folder's path looks like a cloud-drive folder (OneDrive, Dropbox, Google Drive, iCloud), it warns once and asks whether to go on.
2. Asks: create a private GitHub repository, or connect a repository by its address.
3. **Create** needs the `gh` command, signed in. It asks for a name, `notoak-notes` to begin with, and creates the repository as private. Without `gh`, it says so and offers Connect.
4. **Connect** asks for the address. The engine accepts or refuses it.
5. Finds out whether the repository is public (see below). Public: setup stops with the message. Cannot be checked: warns once and asks whether to go on.
6. Does the engine's first run and turns sync on.

On a second computer the same command with Connect joins the notes already there with the repository's notes. Nothing is removed on either side.

**While sync is on**

- A run starts 5 seconds after a note was saved or a note file changed, when the window gets focus, every 5 minutes, and at start-up.
- Only one run at a time. A trigger during a run causes one more run after it.
- Offline is not an error: the item says offline and the next trigger tries again.
- A pause shows its message once, not on every trigger, and stays visible in the status bar. Sync Now tries again.
- For "many notes removed" the message has two buttons. Apply runs once more with the removal allowed; Keep stays paused.
- When a run keeps two versions of a note, one message says so, and the second version's row shows `from <device>` to the right in the lists.
- An open note that sync changed follows the editor's own handling: reloaded when it has no unsaved typing, asked about when it has.

**Public or private.** For a GitHub address, where `gh` is installed and signed in, `gh repo view` gives the visibility: at setup and at most once an hour afterwards. Public pauses sync. Any other answer, another host or no `gh` means "cannot check": Notoak warns at setup only.

**Turn Off Sync** stops the timers and starts no further process, also in the other windows open on the notes folder from their next trigger on. The `.git` folder, the repository and every note stay as they are. Set Up Sync on the same folder turns it on again without asking for the address.

**Where the state is kept.** Whether sync is on, and when the visibility was last checked, are kept by the extension for this computer and this notes folder, not in the notes folder. The device name is a setting.

**Sync off means off.** Until Set Up Sync has finished, and after Turn Off Sync, the extension starts no `git` and no `gh` process and the sync code is not loaded.

## As built

Decided while building, for #30 and later parts:

- **Files:** `apps/vscode/src/syncui.ts` holds setup, timing, the status bar text and the messages. It imports nothing from `vscode`: `extension.ts` gives it the status bar item, the messages, the quick pick, the input box and the extension's global state, so it is tested without VS Code. It loads the engine with `import()` only from Set Up Sync on, or while sync is on; the bundle keeps the engine's code unrun until then.
- **gh** is started like git, with `execFile` and a list of arguments, never through a shell, with its prompts turned off. The visibility is asked as `gh repo view --json visibility --jq .visibility -- github.com/<owner>/<name>`, for a `github.com` address only. `PUBLIC` pauses, `PRIVATE` is private, and anything else, a failure or a missing `gh` included, is "cannot check". Create is `gh auth status --hostname github.com`, then `gh repo create --private -- <name>`; the address is the `https://github.com/...` line gh prints.
- **Kept per notes folder** in the extension's global state, under `sync:<folder>`: whether sync is on, the address, whether the first run still has to finish, and the last visibility answer with its time. Nothing is kept in the notes folder.
- **First run** (owner's decision): when it cannot finish at setup (sign-in, offline, repository missing), sync is on anyway and shows the pause or offline state; every trigger runs the first run again until it ends synced, and "Sync is on…" is shown then. A repository that holds other files undoes the setup and forgets the address, so the next setup asks again.
- **Sync Now while sync is off** runs Set Up Sync (owner's decision). A folder that has an address, after Turn Off Sync or after setup stopped at a public repository, is set up again without asking for it. Turn Off Sync while sync is off for the folder does nothing.
- **Create failed** is a new string, added to the table above (owner's decision).
- **Visibility after setup** is asked again when the last answer is an hour old, and on every Sync Now, so a repository made private continues at once. Once the answer was public, only a private answer ends the pause, at setup too: a check that fails leaves it public (#37). The answer is kept for the folder and address it was asked for, also when the notes folder changes or sync is turned off meanwhile. During a first setup only a public answer is kept, with its address; that turns nothing on, and the next setup uses that address. A public answer that arrives while setup asks whether to go on stops that setup. When Set Up Sync is run again before an earlier one has ended, the one that got its address last goes on, and the other stops without turning sync on; one cancelled before it has an address stops nothing. Only one setup at a time gives the folder's repository its address, after the earlier one's has ended, and a setup that a newer one replaced before that step stops without changing it, so the address git has is always the one Notoak keeps (#39).
- **A pause's message** is shown once; it shows again only after Sync Now or after sync has got past it. "Many notes removed" reads the count from the engine's message: the notes Apply would remove. A run that ends busy, because another window's run holds the lock, keeps Apply for this window's next run (#42). The engine's other "not Notoak's state" refusals (no address, no `.git`) show its own words after "Sync is paused:".
- **While a run is going**, in this window or another on the same notes folder, Notoak's own saves wait until it ends, and no closed note's file is renamed. Another window's run is seen only by the engine's lock file `.git/notoak.lock`, checked four times a second until it is gone; a lock older than two minutes, which the engine would take over, holds nothing, so a run of another window that lasts longer stops holding saves (#42). A save by hand (Ctrl+S) is not held: the engine's own check stops its write for a note changed after its commit, which leaves only the instant between that check and git's write.
- **A run that writes notes** is seen by the file watcher like any change, so one more run follows it 5 seconds later; that run finds nothing to do and ends after one fetch.
- **The address** is kept as it was typed, in the extension's global state and in the repository's own git settings, and shown only with any user part removed. An `https://` address with a user part is therefore refused in the address box, with its own message (#37).
- **Start-up:** the extension now also starts with VS Code (`onStartupFinished`), so the start-up run and the triggers work before the side bar is opened. While sync is off this only draws the lists.
- **Second versions** show `from <device>` in the lists, read from the file name `<name> (from <device>).txt`, after the folder in the flat lists.
- **Several windows on one notes folder** (#41) share the kept state. Every run reads it first: a run that finds sync turned off in another window stops this window's timers before the engine is loaded or any process starts. Turn Off Sync works whenever the kept state is on, also in a window opened before sync was set up elsewhere, and such a window takes up sync the next time it gets focus. That a window sees another window's change without a reload is VS Code's behaviour: read in its source, not stated in its API documentation, and not tried. The whole record is kept as one value, so a visibility answer written by one window in the instant before another window's Turn Off arrives can write "on" back.
- **A tab on a note that a run renamed, moved or removed** is closed once the run under way has ended, if the file is still gone, as Archive and Move close theirs: typing in it would make the old file again. A tab with unsaved typing is left open, so the typing becomes a note of its own. So is a tab whose note has no text, in a file tab or a new note's tab: a note emptied and saved by hand leaves an empty file that Notoak removes a minute later, and there is nothing old in it to bring back.
- **A folder removed by a run** (#46): the editor reports only the folder when a folder goes with its notes, so the tabs on notes inside it are matched too, by the same rule. That the editor reports it this way was read in VS Code's code, not tried.
- **Set Up Sync on a notes folder that does not exist yet** makes the folder first, as saving a first note does (#46).
- **"Two versions … were kept"** is shown for every second version a run lists, also when that run ended offline or paused at the upload; the next run does not list it again (#46).
- **Not tried by hand** while building: nothing in this part was tried in VS Code; the tests run the code without it. Create was tested only against a stub of `gh`; no repository was created.

## Scope

- `apps/vscode/src/extension.ts`, a new `apps/vscode/src/syncui.ts` for setup, timing and the status bar item, `tree.ts` for the `from <device>` text, `apps/vscode/package.json` (three commands, one setting), and tests.
- Calls the engine in `apps/vscode/src/sync/`; changes there only to fix a fault found here.
- Quick-pick lists, input boxes, messages and one status bar item. No custom page.
- The part's document in `docs/`.

## Design

```
 status bar:   Notoak: synced            click opens:
                                          +---------------------------------+
                                          | Sync Now                        |
                                          | Turn Off Sync                   |
                                          | Synced with <address>           |
                                          +---------------------------------+
```

| Where | Words |
|---|---|
| Commands | Notoak: Set Up Sync · Notoak: Sync Now · Notoak: Turn Off Sync |
| Status bar | Notoak: synced · Notoak: syncing… · Notoak: offline · Notoak: sync paused |
| Setup choices | Create a private GitHub repository · Connect a repository by its address |
| Input boxes, empty | Repository name · Repository address |
| Setting `notoak.sync.deviceName` | Name of this computer in second versions of a note. Leave empty to use the computer's name. |
| Sync turned on | Sync is on. Your notes sync with <address>. |
| Sync turned off | Sync is off. Your notes and the repository are unchanged. |
| Two versions kept | Two versions of “<title>” were kept. The other one is from <device>. |
| No git, or too old | Sync needs Git 2.39 or later on this computer. Your notes still work without it. |
| No `gh` for Create | Creating a repository needs the GitHub CLI (gh), signed in. You can connect a repository by its address instead. |
| Folder inside a repository | The notes folder is inside another Git repository. Choose a notes folder of its own, then set up sync. |
| Folder already a repository | The notes folder is already a Git repository of its own. Choose a notes folder that is not, then set up sync. |
| Cloud-drive folder | The notes folder looks like it is inside a cloud-drive folder. Two sync tools on one folder can damage it. · Continue · Cancel |
| Address refused | That is not a repository address Notoak can use. |
| Address with a sign-in in it | Remove the name or token before the @ from the address, and sign in with Git instead. Notoak does not store sign-in details. |
| Repository holds other files | That repository holds files that are not notes. Choose an empty repository or one that holds only notes. |
| Create failed | Notoak could not create the repository: <gh's message> |
| Cannot check visibility | Notoak cannot check whether this repository is private. Your notes will be uploaded to it. · Continue · Cancel |
| Paused: public | Sync is paused: the repository is public, so anyone could read your notes. Make it private, then run Notoak: Sync Now. |
| Paused: sign-in | Sync is paused: Git could not sign in to <host>. Sign in with Git in a terminal, then run Notoak: Sync Now. |
| Paused: many removed | Sync is paused: another computer removed <count> notes. · Apply · Keep |
| Paused: not Notoak's state | Sync is paused: the notes folder is in the middle of a Git operation started outside Notoak. Finish it, then run Notoak: Sync Now. |
| Paused: history rewritten | Sync is paused: the repository's history was rewritten. Notoak changed nothing. |
| Paused: repository missing | Sync is paused: the repository at <address> was not found. |
| Paused: other | Sync is paused: <git's message> |

States: sync never set up (no status bar item); syncing; synced; offline; each pause; two versions kept; turned off.

Keyboard: every action is a command, and the status bar item's menu is a quick-pick list.

## Testing

- Timing with a fake clock: one save causes one run after 5 seconds; several saves in a row cause one run; a trigger during a run causes exactly one more; nothing runs while off.
- A test that fails if a process is started, or the sync code is loaded, before sync is set up.
- Setup against a bare repository in a temporary folder: an empty one, one that holds notes, one that holds other files (refused), a folder inside a repository (refused), a folder that is already a repository of its own (refused before anything is asked, and no `gh` command is run).
- Each pause reason shows its message once across three triggers.
- Two windows on one notes folder, two sync objects on one store: Turn Off Sync in one stops the other's next run; Turn Off Sync and the next focus work in a window opened before the other set sync up (#41).
- A clean tab on a removed note is closed once the run has ended; it stays when the file came back, the tab holds unsaved typing or the note has no text (#41).
- Run with at most two workers and one test run at a time.
- By hand: two notes folders on one computer in two VS Code profiles, both connected to one private repository: a note typed in one appears in the other; the same line changed in both gives two versions; network off and on again; tracker questions 6 and 7. Create is tried once with a throwaway private repository.

## Acceptance criteria

- [ ] Before Set Up Sync finishes, and after Turn Off Sync, no `git` or `gh` process is started (test).
- [ ] Create makes a private repository, never a public one, and sync is on afterwards.
- [ ] Connect on a second folder ends with both folders holding every note of both.
- [ ] A saved note reaches the other folder without any command being run.
- [ ] The same line changed in two folders ends as two notes in both, with the message shown once.
- [ ] A public repository pauses sync with its message, and sync continues after it is made private and Sync Now is run.
- [ ] "Cannot check" never counts as private: it warns at setup.
- [ ] Each pause shows its message once and the status bar says paused until it is solved.
- [ ] Turn Off Sync leaves `.git`, the repository and every note unchanged.
- [ ] Every string shown is in the Design table.
- [ ] No message, log line or setting holds a password or token.
- [ ] Tracker questions 6 and 7 are answered in a comment on this issue.

## Out of scope

- Creating a repository on any host but GitHub.
- A list of the repositories the person owns to pick from.
- A screen that compares two versions of a note.
- Sync in the Claude Code panel and in VS Code for the Web.
- The README and the listing (#30).
