# Changelog

## 0.2.0

- Folders for notes: New Folder, Rename Folder and Remove Folder (for an empty folder), and moving a note by dragging it or with Move to Folder…. Archive keeps a note's folder, and Restore puts it back.
- Search Notes puts title matches first and shows the matching line.
- A Recent list of the ten notes changed last.
- A note's file is named from its title when its last tab is closed, once. Notes made in the Claude Code panel keep their date names until they are opened and closed in VS Code.
- Sync between computers through a private Git repository, off until you run Notoak: Set Up Sync. It uses the Git on your computer (2.39 or later), stores no password and no token, keeps both versions when the same lines of a note changed on two computers (other changes are joined into one note), never writes a conflict marker into a note, and pauses and says why when something is wrong. Turn Off Sync reaches every window of the same VS Code profile on the notes folder. A notes folder that is already a Git repository with commits that Notoak did not make is refused. New commands: Notoak: Set Up Sync, Notoak: Sync Now and Notoak: Turn Off Sync; a status bar item while sync is on; the `notoak.sync.deviceName` setting.
- Notoak now starts when VS Code starts, so that sync can run before the side bar is opened. While sync is off it starts no `git` or `gh` process, except while Set Up Sync runs.
- The Claude Code panel shows the notes of every folder.

## 0.1.0

First version.

- Notoak's own icon in the activity bar, with a Notes list and an Archived Notes list.
- A note opens as its text file in an editor tab and saves itself about a second after you stop typing.
- Notoak: New Note, Notoak: Search Notes and Notoak: Refresh.
- Archive and Restore.
- The Notoak: Folder setting.
