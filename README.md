# Notoak

Notes beside your work, as plain text files you own, in a Claude Code panel and a VS Code side bar. Install it for [Claude Code](#claude-code), from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mdadnanengg.notoak) or from [Open VSX](https://open-vsx.org/extension/mdadnanengg/notoak).

Folders, the Recent list, ranked search, file names from titles and sync are new in 0.2.0: the two stores have them once 0.2.0 is published there, and carry 0.1.0 until then.

In VS Code, a side bar with three lists. A note opens as its text file in an editor tab:

```
 activity bar    side bar                                   editor
+-----+  NOTOAK                                ...   | app.ts | Standup points.txt x |
| [ ] |  v RECENT                                    | 1  Standup points           |
| [ ] |     [=] Standup points                       | 2                           |
| [N] |     [=] App names               ideas        | 3  - finish the login fix   |
+-----+  v NOTES                  + [F] search r     | 4  - ask about the deploy   |
            v [F] ideas                              |                             |
                [=] App names                        |                             |
            > [F] work                               |                             |
            [=] Standup points                       |                             |
         v ARCHIVED NOTES                            |                             |
            [=] Old ideas                            |                             |

 status bar:   Notoak: synced        (only while sync is on)
```

In Claude Code, a panel beside the conversation. A note that is in a folder shows the folder's name:

```
NOTOAK
[ Search notes ]
+------------------------------------------+
| Title                                    |
| Take a note…                             |
|                                   [save] |
+------------------------------------------+
+------------------------------------------+
| Standup points                           |
| - finish the login fix                   |
| Edit  Archive                            |
+------------------------------------------+
+------------------------------------------+
| App names                                |
| ideas                                    |
| Edit  Archive                            |
+------------------------------------------+
```

## What it does today

- Notes are plain `.txt` files that you own. The first line is the title.
- Folders for notes, in VS Code: make and rename them, remove empty ones, and move notes between them. The Claude Code panel shows the notes of every folder.
- Search in both interfaces, and a Recent list in VS Code. VS Code's search shows the matching line and puts title matches first.
- A panel beside the conversation in Claude Code, and a side bar in VS Code, on the same folder.
- Archive instead of delete. Archived notes can be restored in VS Code.
- Sync between computers, if you turn it on, in VS Code. It uses the Git that is already on your computer and stores no password and no token. It is off until you set it up.

## What it does not do yet

- Formatting, tick-box checklists, images and attachments. A note is a title and plain text; there is no rich text editor.
- Lists that continue when you press Enter.
- Links between notes, labels, colours, pinning and reminders.
- Deleting a note for good from inside Notoak. To remove one, delete its file; with sync on, its text stays in the repository's history.
- Restoring a note from the Claude Code panel. It also cannot make, rename or remove folders, or move notes.
- Moving a folder into another folder, and moving several notes at once.
- Two people working on one note at the same time.
- Searching archived notes.
- Notes kept inside a project folder as a feature, and good performance beyond about a thousand notes.
- Sync needs Git 2.39 or later. Creating a repository from Notoak needs the GitHub CLI (`gh`), signed in, and works for GitHub only. A repository on any other host has to exist already, and you connect it by its address.
- The Claude Code panel does not sync. Notes the panel writes are synced the next time VS Code runs.
- Sync does not carry a folder that holds no note, and has no screen to compare two versions of a note.
- VS Code for the Web, where Notoak does not run at all, and ordinary Claude chat.

Known limits:

- In VS Code a note's file is named from its title when its last tab is closed, once and never again. Until then, and for a note made in the Claude Code panel until it has been opened and closed in VS Code, the file has a date and time for its name and the tab is labelled with it. A tab that is closed by being replaced in the editor's preview counts as closed, and a closed tab reopened after the rename opens the old, empty address. If a sync run is under way when the tab closes, or the title gives no usable file name, the file keeps its date name until a later close can name it.
- In VS Code a new note's first tab is not a plain file to the editor: _Reveal in File Explorer_ is missing on it until you close the tab and open the note again from the list.
- In VS Code a file that already had a byte-order mark keeps it.
- VS Code reads a note as UTF-8 unless you tell it otherwise. If the file is in another encoding, the characters VS Code cannot read are replaced for good once you type in the note and it saves itself. Convert the file to UTF-8 first.
- VS Code turns Notoak off in Restricted Mode, in a window whose folder you have not marked as trusted.
- VS Code starts Notoak when it starts, so that sync can run before you open the side bar. With sync off, this draws the lists and, as every load of them does, removes empty `.txt` files older than a minute from the notes folder.
- VS Code's search puts the best match first with a setting that is outside its official extension API. An editor that refuses it uses its own order, and search still works.
- If you use only the Claude Code panel, each archived note leaves an empty file behind, until you run the VS Code extension on the folder or remove the files by hand.
- The Claude Code pane shows in the terminal, in local sessions of the desktop app's Code tab, and in the VS Code chat panel. It does not show in remote sessions of the desktop app.

## Getting started

### Claude Code

Needs Claude Code 2.1.287 or later in the terminal, or extension 2.1.299 or later in the VS Code chat panel.

1. In the terminal, run `claude plugin marketplace add mdadnanengg/notoak` and then `claude plugin install notoak@notoak`. In the desktop app, open a session in the Code tab and type `/plugin marketplace add mdadnanengg/notoak`, then `/plugin install notoak@notoak`.
2. Click **Notoak** in the line under the prompt, or type `/note`, to open the panel.
3. Write a title and some text. Enter saves the note, Tab moves to the next field or note, and Escape hands the keyboard back.
4. Each note has **Edit** and **Archive**. The folder setting is called Notoak in `/config`.

A note longer than 16,384 characters, or one that holds control characters or is not UTF-8, is listed in the panel but can only be opened in another editor.

### VS Code

Needs VS Code 1.86 or later. It always uses the notes on your own computer, also in a remote window. Editors built on VS Code, such as Cursor and VSCodium, find Notoak on Open VSX.

1. Install it from the Extensions view, or run `code --install-extension mdadnanengg.notoak`. Notoak's icon is then in the activity bar.
2. In the title bar of the Notes list, choose **New Note** and type. The note saves itself about a second after you stop typing, and when its tab loses focus.
3. Choose **New Folder** to make a folder. Drag a note onto a folder, or use **Move to Folder…** in the note's menu.
4. **Search Notes** is in the same title bar. **Archive** is on each note and **Restore** on each archived note.

The Command Palette has Notoak: New Note, New Folder, Search Notes, Refresh, Set Up Sync, Sync Now and Turn Off Sync, and Move to Folder… while a `.txt` file is in the active editor; the other actions are on the rows of the side bar. The folder setting is called Notoak: Folder. There is no keyboard shortcut to begin with: open Preferences: Open Keyboard Shortcuts, search for Notoak: New Note and press the keys you want.

### Turn on sync

1. In the Command Palette, run **Notoak: Set Up Sync**.
2. Choose **Create a private GitHub repository** (needs `gh`, signed in) or **Connect a repository by its address** (the repository must be empty or hold only notes, apart from a README, LICENSE, `.gitignore` or `.gitattributes` file at its top). A notes folder that is already a Git repository with commits that Notoak did not make is refused before anything is asked. The address can be `https://host/path`, `ssh://user@host/path` or `user@host:path`. An `https://` address with a name or a token before an `@` is refused; type an `@` in its path as `%40`.
3. That is all. Notoak then syncs 5 seconds after a note is saved, when the window gets focus, every 5 minutes and when VS Code starts. **Notoak: Sync Now** does it at once, and **Notoak: Turn Off Sync** stops it (a run under way finishes) and leaves your notes and the repository as they are. It stops sync in every window of the same VS Code profile on the notes folder, each at its next sync. Sync turned on in one window starts in another open window the next time that window gets focus. After Turn Off Sync, Set Up Sync or Sync Now turns it on again with the same repository, without asking for its address: Notoak cannot yet change the repository of a notes folder.
4. The status bar shows Notoak: synced, syncing…, offline or sync paused. Click it for the menu. When sync pauses, it says why. If a run would remove more than 20 notes, or more than half of them, it pauses and asks first. A note that comes back in the same folder under a new name with the same title, as a renamed note does, is not counted as removed.
5. A tab left open on a note that sync renamed, moved or removed is closed after the run, unless it holds unsaved typing or no text.

If the same lines of a note change on two computers, both versions are kept and nothing is lost: one stays under the note's name, and the other is saved beside it as `<name> (from <computer>).txt`. Nothing is merged by guessing. If the note also got a different name on each computer, each name keeps its own computer's text. In the rare case that sync cannot keep the two versions apart, it pauses with a message that names the note. It never writes a conflict marker into a note. A note the other computer adds to a folder you renamed here stays in a folder with the old name. Git has to be able to sign in by itself, with the credentials you already use for it.

## How your notes are stored

Every note is one plain `.txt` file that you can open in any editor. The first line is the title. After an empty line comes the text:

```
Standup points

- finish the login fix
- ask about the deploy
```

The files are in the `Notoak` folder in your home folder, unless you choose another folder in the settings. A folder you make is a folder inside it. Any `.txt` file of at most 1 MB that you put in the folder yourself is a note too. A larger one is ignored: it is not listed, not saved by itself and not synced. Archiving moves a note to the same path inside the `archive` folder, and Restore puts it back. Notoak's own code never removes a note that has text: to remove one, delete its file. With sync on, its text stays in the repository's history, and a run also removes here a note that another computer removed.

The exact rules are in the [storage contract](packages/note-format/README.md).

## Privacy

- Your notes are files in a local folder. Notoak has no account and collects nothing.
- Sync is off until you turn it on. While it is off, Notoak starts no `git` and no `gh` and makes no network request, except while Set Up Sync runs: a setup you cancel can leave a `.git` folder in the notes folder. If you turn it off while a run is under way, that run finishes first. Turning it off reaches every window of the same VS Code profile on the notes folder: each one stops at its next sync, before it starts anything. Another profile, or another editor such as Cursor, keeps its own setting: turn it off there too.
- While sync is on, your notes are uploaded to the repository you chose, by the `git` on your computer, with its own sign-in. Notoak stores no password and no token, and Notoak's own code makes no network request.
- Notoak creates private repositories only. It asks whether the repository is private when you set sync up, again when the last check is an hour old and on every Sync Now, and it pauses sync if the repository is public. After that, only the answer that it is private ends the pause; a check that fails does not. The check works for GitHub addresses only, through `gh`. When Notoak cannot check, because the repository is on another host or `gh` gives no answer, it says so when you set sync up and asks before it uploads.
- A note you delete by hand on one computer is removed on the others. Its text stays in the repository's history.
- If you put the folder inside a cloud-drive folder, that provider syncs it too. At setup Notoak warns you that two sync tools on one folder can damage it, but only when the folder's path contains the name of a cloud drive it knows, such as OneDrive or Dropbox. It makes no promise about such a folder.
- Installing and updating Notoak go through the stores and GitHub, and use the network.
- In Claude Code, the panel and its command start no model turn, register no tool and change nothing the model is told. The reply to `/note` is display-only and never contains note text.
- A Claude Code mod is not sandboxed: it runs with your own access. It can read and write files, start processes, make network requests and see prompts and tool calls. Notoak's mod uses only reading, writing and listing files in the notes folder, its pane and its one button, its one command, its session state, its own store, its one setting, and the home-folder environment variable.
- The VS Code extension shows no custom page, so nothing can run a note's content.

Claude Code can read any file it is allowed to read. If you ask it about a note, or keep the notes folder inside a project, it can read your notes like any other file. The default folder is outside every project for this reason.

## What Notoak cannot promise

- Text typed in the last second before a crash or power cut. While a sync run is under way, Notoak waits for it to end before it saves, so this can be longer.
- A note saved by hand, by the Claude Code panel, by another VS Code window or by another program in the instant in which a sync run writes that same note. The version from the other computer can replace that save.
- A save by the Claude Code panel that is cut off half-way. Claude Code does not say that its file write is all-or-nothing.
- A disk that fails, or a file changed or deleted by you, another program or a cloud-drive client.
- Unsaved text in VS Code if you have turned off the editor's backup of unsaved files.
- That your notes stay private once synced. They are as private as the repository and the account that owns it, and a repository's history keeps text that was later deleted.
- That a repository you made public is noticed at once: the check runs when sync is set up, when the last answer is an hour old and on Sync Now. A check that fails finds nothing, so sync goes on if no earlier answer was public.
- Rare cases of timing, each within about a second. If you set sync up twice for one folder with two different addresses, Git can be left with one address and Notoak with the other: your notes then go to Git's address, while Notoak shows and checks the other ([#39](https://github.com/mdadnanengg/notoak/issues/39)). If you make the repository public while two checks of it overlap, the older answer, private, can count as the newest until the next check. If a check ends in one window at the instant you turn sync off in another, it can turn sync back on.
- Rare cases in sync, tracked in [#42](https://github.com/mdadnanengg/notoak/issues/42): a note on one computer and a folder with the same name on the other leaves a file with `~` in its name that is not a note; a second version can be labelled as from "another device"; a rename that changes only capital letters, made on Linux, can pause sync on Windows and macOS; a file that is not a note can be removed when the other computer has a folder of that name; a `.gitattributes` file in the repository can change line endings; and Apply on a "many notes removed" pause, pressed while another window is syncing, can be lost, so the pause stays until Sync Now.
- That two computers never disagree. Sync keeps both versions rather than choose. Sync pauses and says so when it meets something it does not understand, such as a repository whose history was rewritten. If it is the upload that is refused, changes from the other computers may already be in your folder.

## Development

The checks run on Node.js 22. Git is needed too. In a copy of this repository:

```
npm install
npm run check
```

`npm run check` runs the formatting, lint, type and test checks of both interfaces. The Claude Code panel has its own checks: `claude plugin validate . --strict` and `claude plugin test apps/claude-code`. The sync tests run against the installed Git.

To build the VS Code extension and install it from the file:

```
npm run package --prefix apps/vscode
code --install-extension apps/vscode/notoak-0.2.0.vsix
```

To try it without installing it, run `npm run build --prefix apps/vscode` and then `code --extensionDevelopmentPath="$PWD/apps/vscode"` (in a Command Prompt, write `%CD%` instead of `$PWD`). To try the panel for one session, run `claude --plugin-dir path/to/notoak/apps/claude-code`. The specifications are in [docs](docs).

## Licence

[MIT](LICENSE)
