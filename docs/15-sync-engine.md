# Notoak 0.2 part 5: sync engine on the installed git, tested against real git

**Issue:** [#28](https://github.com/mdadnanengg/notoak/issues/28) · **Priority:** high · **Blocked by:** #24 · **Tracker:** [#23](https://github.com/mdadnanengg/notoak/issues/23) · **Wave 2:** starts when #24 is merged. Runs beside #25 and #26.

## Summary

The part of sync that has no screen: plain functions that take a notes folder and bring it and its repository to the same state, using the `git` already on the computer. It is built and tested on its own, with real git in temporary folders, before any button exists. A notes tool that loses a paragraph once is not trusted again, so this part is mostly tests.

## Current behavior

There is no sync. The README lists "Sync between computers by Notoak itself" under what Notoak does not do (`README.md:152`), and nothing in `apps/vscode/src` starts a process.

## Expected behavior

**One run.** Given a notes folder that was set up for sync, a run:

1. Checks the folder first (see "Pauses"). A failed check ends the run with nothing changed.
2. Records this computer's changed note files as one commit, if there are any.
3. Fetches the repository.
4. Brings the two sides together by the table below.
5. Pushes. If the push is refused because another computer pushed in between, it goes back to step 3, at most three times.
6. Returns a result: the state, the notes that now have two versions, and for a pause the reason.

| Case | Result |
|---|---|
| Nothing changed anywhere | No commit; state synced |
| Changed here only | Committed and pushed |
| Changed there only | The files here are updated |
| Different notes changed on both sides | Both changes kept |
| One note changed on both sides, different lines | Joined by git |
| One note changed on both sides, the same lines | This computer's version stays in place. The other is saved beside it under the contract's second-version name. Both are pushed |
| A note removed on one side and edited on the other | The edited note is kept |
| The same new file name on both sides, different text | Both kept; the arriving one gets the second-version name |
| A note renamed or moved on one side and edited on the other | The edit lands on the renamed file when git can follow it; otherwise both files are kept |
| A note moved to a different name on each side, the same lines changed | Each name keeps its own computer's text |
| A note moved to a different name on each side, different lines changed | Both names hold the joined text |
| A note moved onto a name the other side also made, the same lines changed | The moved note keeps its text, the other side's new note is saved beside it as a second version, and the other side's edit stays under the old name |
| The host cannot be reached | State offline; this computer's commits wait for the next run |
| A file that is not a note, on either side | Never staged, never changed, never removed |

A second version is made only for a real clash. No conflict marker is ever written into a file, also not for a moment: the clash is found without touching the files (for example with `git merge-tree --write-tree`), and only finished files are written.

**Pauses.** A pause changes nothing and returns a reason. Anything the engine does not recognise is a pause too.

| Reason | When |
|---|---|
| No git, or older than 2.39 | Checked before anything else |
| Sign-in needed | Git cannot sign in to the host |
| Repository is public | The visibility given by the caller says public |
| Many notes removed | Applying the other side would remove more than 20 notes, or more than half of this folder's notes. Every removed note is counted, also when other notes arrive with it, except one that comes back in the same folder under a new name with the same title, as a note renamed and rewritten does. The pause stays until the caller runs again with "apply" |
| Not Notoak's state | Another branch is checked out, the head is detached, or a merge, rebase or cherry-pick is in progress |
| History rewritten | The repository's branch no longer contains what this computer last fetched |
| Repository missing | The address no longer answers as a repository |
| Other | Any git error not listed, with git's own message |

**Running git**

- Git is started with Node's `execFile` and a list of arguments, never through a shell.
- A repository address is accepted only as `https://`, `ssh://` or `user@host:path`. It is never placed where git could read it as an option, and transports that run a command are refused.
- Every call turns off, for that call only: line-ending conversion, hooks, commit signing and quoted paths. Terminal prompts are off and ssh runs in batch mode, so a missing sign-in fails instead of waiting. Each call has a time limit of 120 seconds.
- The person's global git settings are never changed. If git has no name and e-mail, the engine sets them for this repository only, from the device name.
- No password, token or address with a password in it is logged or returned in a message.

**One run at a time.** A lock file inside `.git` keeps two VS Code windows on the same folder from running together. A lock older than two minutes whose owner is gone is taken over.

**Setup functions**, used by #29: turn a folder into a repository; attach an address; first run against an empty repository (push) and against one that already holds notes (both sets of notes are kept; the same path on both sides with different text gives a second version). A repository that holds any file that is not a note file is refused, apart from `.gitignore`, `.gitattributes`, and a `README` or `LICENSE` file at the top. A notes folder that sits inside another repository is refused, and so is a notes folder that is already a repository with commits that Notoak did not set up (it has no `notoak.branch` setting).

## As built

Decided while building, for #29 and later parts:

- **Files:** `apps/vscode/src/sync/git.ts` (starting git, the address check, what git's messages mean), `run.ts` (`run`, `firstRun`, the lock, the second-version name) and `setup.ts` (`init`, `attach`).
- **Calls:** `init(folder)` and `attach(folder, address)` return nothing when done, or a refusal with a reason and a message. `firstRun(folder, options)` is run until it ends synced; after that, `run(folder, options)`. Options: `visibility`, `apply`, `device` (default: the computer's name). A result has a state (`synced`, `offline`, `paused` or `busy` when another window is running), the notes that now have a second version with that version's path, and for a pause the reason and git's message.
- **Branch:** the first run takes the repository's default branch (`main` for an empty repository) and records it in the repository's own settings as `notoak.branch`.
- **Only https and ssh** reach a host: every call sets `protocol.allow=never` with https and ssh allowed. A person's own setting for one protocol still wins; a transport that runs a command never does.
- **Second versions:** the device in `(from <device>)` is read from the other side's commit message (`Sync from <device>`), else its author. The commit is the one that made the other side's text, found by that text, so a note this computer moved while the other edited it under the old name is named after the other computer too; only when no such commit is found is the log of the note's path read (#42). In one case it is this computer's own name: a note the other computer moved onto a name this computer also made, where this computer's own new note is the one saved as the second version. No second version is made when the other side's text is already a note in the joined result, so a run stopped after writing its files and run again makes no duplicate.
- **Writing:** the joined result is written by `git restore`, for note paths only, before the branch is moved. A note that changed since the run's commit stops the write, and the run begins again from its commit. A file in the way that the run cannot commit (a note over 1 MB, a file git ignores, or another note whose name differs only in case on a disk that ignores case) pauses the run with reason "other" and that path in the message. A rename that changes only the case of a note's name, made where case counts, is applied on a disk that ignores case: the old name is taken out of the index only, because git would otherwise remove the file it had just written (#42). Each folder a written note needs is checked first: when one of them is a file here, and not a note that leaves in the same run, the run pauses with reason "other" and the message "<note> cannot be written: <name> is a file here and a folder on the other computer. Rename one of them, then run Notoak: Sync Now.", since git would remove that file to make the folder (#42).
- **A file against a folder:** when one side has a file and the other a folder of the same name, git would move the file to `<name>~<commit>`, which is not a note. The run pauses instead, with reason "other" and the message "<name> is a file on one computer and a folder on the other. Rename one of them, then run Notoak: Sync Now." (#42).
- **Attributes:** a `.gitattributes` in the repository is obeyed from the index even when it is not on disk, and attributes outrank `core.autocrlf`. Every run makes sure the last line of the repository's own `.git/info/attributes`, which outranks any `.gitattributes`, is `* -text -ident -filter !eol !working-tree-encoding !merge !conflict-marker-size`, adding it at the end when it is not, so notes keep their bytes and the join is git's own on every computer. A `.gitattributes` is therefore still accepted at the first run (#42).
- **Moves that git joins itself:** when git follows a move and the same lines changed, `merge-tree` can store its own join of the two texts, with markers, as one side's file. Those markers open with a line of seven or more `<` and the name of one of the run's two commits, which no note a person wrote holds. Only such a file is replaced, by that side's own file from its commit; every clean join git made is kept. When the side has no file at that name, the run pauses with reason "other" and the note's name. For a move onto a name the other side also made, which git reports as "rename involved in collision", the moved note keeps the name, the other side's file there becomes the second version, and when git's join was replaced the other side's edit stays under the old name (#40). Those messages carry their kind only from Git 2.39, which is therefore the lowest version.
- **No folder renames:** git's guess that a whole folder was renamed is turned off for the join (`merge.directoryRenames=false`). A note the other side added to a folder this side renamed stays in a folder of the old name, and a folder whose notes were moved to several folders cannot stop the join.
- **ssh** gets `-o BatchMode=yes` only when the command is OpenSSH's `ssh`; a program set in `GIT_SSH` or another program in `core.sshCommand` (such as plink) is used as it is.
- **The address check** also refuses an `https://` address with any user part, a name or a token, because git keeps the address as plain text (#37). Any `@` in an `https://` address counts as one, since git and Node's `URL` read a `\` or a `/` before it differently; an `@` in a path is typed as `%40`. `ssh://user@host/path` and `user@host:path` are accepted: there the user is not a secret.
- **A pause after the write:** the second versions are written and the branch moved before the upload, so a run that pauses at the upload still lists them in its result, as one that ends offline does (#46).
- **The lock** is `.git/notoak.lock`, holding the owner's process number. It is the one file sync itself removes, at the end of each run.
- **Not checked by a test:** a git older than 2.39 (only the version check is tested), and ssh. The case-only rename was tested on a disk that ignores case (Windows); macOS was not tried.

## Scope

- New folder `apps/vscode/src/sync/`: running git, one run, the pause checks, the lock, the second-version name, the setup functions. Plain functions in a few files.
- Nothing in this folder imports `vscode`. One lint rule in `eslint.config.mjs` enforces it.
- New tests in `apps/vscode/test/sync/`.
- `.github/workflows/check.yml` only if the runner needs a step to make git available to the tests.
- No change to `extension.ts`, the manifest or any list. No command, no status bar, no timer.
- The part's document in `docs/`.

## Testing

Real git, no fake:

- A helper makes one bare repository as the host and two or more notes folders as computers, all in a temporary folder, and removes them afterwards.
- One test per row of both tables above.
- A run that is stopped between its steps (after the commit, after the fetch, before the push) is followed by a normal run that ends in the same state as an unbroken one.
- A random test: a fixed seed, a few hundred small edits, moves and removals spread over two folders with runs in between. At the end both folders hold the same files, and every line that was typed and not removed by its own author is in some file.
- The second-version name, the address check and the mapping from git's error text to a pause reason are tested without git.
- A test proves that a file that is not a note is still there, unchanged and unstaged, after a run.
- Run with at most two workers and one test run at a time; the random test has a time limit.

## Acceptance criteria

- [ ] Every row of the case table and of the pause table has a passing test against real git.
- [ ] After any test, no note file contains a conflict marker that was not typed into it.
- [ ] The random test ends with both folders equal and no line lost, for its fixed seed.
- [ ] A run stopped at any step loses nothing, and the next run finishes the work.
- [ ] A pause leaves the folder byte for byte as it was.
- [ ] An address that starts with `-`, or names a transport that runs a command, is refused before git is started.
- [ ] No file in `apps/vscode/src/sync/` imports `vscode`, and the lint rule fails if one does.
- [ ] No password or token appears in any log line or message the engine can produce.
- [ ] Global git settings are the same before and after the tests.
- [ ] Tracker questions 4 and 5 are answered in a comment on this issue.

## Out of scope

- Anything a person sees: commands, the status bar, messages and timing (#29).
- Creating a repository on a host, and the visibility check itself (#29 calls `gh` and passes the answer in).
- Git LFS, submodules and more than one branch.
- Shortening or cleaning the repository's history.
- Recovering from a rewritten history other than by pausing.
