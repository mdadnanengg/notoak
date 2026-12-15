# Notoak

Notes beside your work, as plain text files you own, in a side bar in VS Code. There is also a panel for Claude Code that uses the same notes folder.

![The Notoak icon in the activity bar, the Notes and Archived Notes lists, and a note open in an editor tab, in a dark theme](images/notoak-dark.png)

![Search Notes open over the notes, in a light theme](images/notoak-light.png)

The pictures show the Notes and Archived Notes lists. Folders, the Recent list and the sync status item are described below.

## What it does today

- Notes are plain `.txt` files that you own. The first line is the title. A note opens as its text file in an editor tab and saves itself about a second after you stop typing.
- Folders for notes: make and rename them, remove empty ones, and move notes between them by dragging or with Move to Folder…
- Search Notes puts title matches first and shows the matching line. A Recent list shows the ten notes changed last.
- Archive instead of delete, and Restore. An archived note keeps its folder.
- Sync between computers, if you turn it on. It uses the Git that is already on your computer and stores no password and no token. It is off until you run Notoak: Set Up Sync.

## What it does not do yet

- Formatting, tick-box checklists, images and attachments. There is no rich text editor.
- Links between notes, labels, colours, pinning and reminders.
- Deleting a note for good from inside Notoak. To remove one, delete its file; with sync on, its text stays in the repository's history.
- Moving a folder into another folder, and moving several notes at once.
- Two people working on one note at the same time.
- Sync needs Git 2.39 or later. Creating a repository from Notoak needs the GitHub CLI (`gh`), signed in, and works for GitHub only; any other host needs an existing repository, connected by its address.
- VS Code for the Web. Notoak does not run there.
- Sync does not carry a folder that holds no note, and has no screen to compare two versions of a note.

A note's file is named from its title when its last tab is closed, once. Until then its tab is labelled with a date and time. VS Code turns Notoak off in Restricted Mode.

## Getting started

1. Open Notoak's icon in the activity bar and choose **New Note** in the title bar of the Notes list. Type a title and some text.
2. Choose **New Folder** to make a folder. Drag a note onto it, or use **Move to Folder…** in the note's menu.
3. **Search Notes** is in the same title bar. **Archive** is on each note and **Restore** on each archived note.
4. To sync, run **Notoak: Set Up Sync** in the Command Palette and choose **Create a private GitHub repository** or **Connect a repository by its address** (`https://host/path`, `ssh://user@host/path` or `user@host:path`; an `https://` address with a name or a token before an `@` is refused). Notoak then syncs after you save a note, when the window gets focus, every 5 minutes and when VS Code starts. **Notoak: Sync Now** does it at once and **Notoak: Turn Off Sync** stops it in every window on the notes folder; a run under way finishes. Turned on again, sync uses the same repository. A notes folder that is already a Git repository with commits that Notoak did not make is refused. While sync is on, the status bar shows Notoak: synced, syncing…, offline or sync paused; click it for the menu.

Needs VS Code 1.86 or later. It always uses the notes on your own computer, also in a remote window.

## How your notes are stored

Every note is one plain `.txt` file that you can open in any editor. The files are in the `Notoak` folder in your home folder, unless you choose another folder in the Notoak: Folder setting. A folder you make is a folder inside it. A file over 1 MB is ignored: it is not listed, not saved by itself and not synced. Archiving a note moves it to the same path inside the `archive` folder. Notoak's own code never removes a note that has text: to remove one, delete its file. With sync on, its text stays in the repository's history, and a run also removes here a note that another computer removed. The exact rules are in the [storage contract](https://github.com/mdadnanengg/notoak/blob/HEAD/packages/note-format/README.md).

## Privacy

- Your notes are files on your own computer. Notoak has no account and collects nothing.
- Sync is off until you turn it on. While it is off, Notoak starts no `git` and no `gh` and makes no network request, except while Set Up Sync runs: a setup you cancel can leave a `.git` folder in the notes folder. If you turn it off while a run is under way, that run finishes first. Turning it off reaches every window of the same VS Code profile on the notes folder: each one stops at its next sync, before it starts anything. Another profile, or another editor such as Cursor, keeps its own setting: turn it off there too.
- While sync is on, your notes are uploaded to the repository you chose, by the `git` on your computer, with its own sign-in. Notoak stores no password and no token, and Notoak's own code makes no network request.
- Notoak creates private repositories only, and pauses sync if it finds that the repository is public; after that, only the answer that it is private ends the pause. It can check GitHub repositories only, through `gh`. When it cannot check, it says so when you set sync up and asks before it uploads.
- A note you delete by hand on one computer is removed on the others. Its text stays in the repository's history.

## More

Source, issues and the full list of limits: [github.com/mdadnanengg/notoak](https://github.com/mdadnanengg/notoak).
