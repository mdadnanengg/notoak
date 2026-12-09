# Notoak

Notes beside your work, as plain text files you own.

## What it looks like

In VS Code, a side bar with two lists; a note opens as its text file in an editor tab:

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

In Claude Code, a panel beside the conversation:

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
| - ask about the deploy                   |
| Edit  Archive                            |
+------------------------------------------+
+------------------------------------------+
| Redis commands                           |
| SET key value EX 60                      |
| Edit  Archive                            |
+------------------------------------------+
```

## Install

### Claude Code

This repository is a plugin source. In the terminal:

```
claude plugin marketplace add mdadnanengg/notoak
claude plugin install notoak@notoak
```

To install from a copy on your computer instead, give the path to the copy, starting with `./`:

```
claude plugin marketplace add ./path/to/notoak
claude plugin install notoak@notoak
```

In the desktop app, open a session in the Code tab and type `/plugin marketplace add mdadnanengg/notoak`, then `/plugin install notoak@notoak` and choose where to install it.

To try the panel for one session without installing it, run `claude --plugin-dir path/to/notoak/apps/claude-code`.

Click **Notoak** in the line under the prompt to open or close the panel, or type `/note` to open it. Enter saves the note, Tab moves to the next field or note, and Escape hands the keyboard back. Each note has **Edit** and **Archive**. The folder setting is called Notoak in `/config`.

A note longer than 16,384 characters, or one that holds control characters or is not UTF-8, is listed in the panel but can only be opened in another editor. All but one that is not UTF-8 can be archived from the panel.

It needs Claude Code 2.1.287 or later in the terminal, or extension 2.1.299 or later in the VS Code chat panel. It is not available in ordinary Claude chat.

### VS Code

Install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=mdadnanengg.notoak), or search for Notoak in the Extensions view. From the terminal:

```
code --install-extension mdadnanengg.notoak
```

Editors that use Open VSX instead, such as VSCodium and Cursor, find it as [Notoak on Open VSX](https://open-vsx.org/extension/mdadnanengg/notoak): search for Notoak in their Extensions view.

To build it yourself, make the package from a copy of this repository and install it. In the repository's folder:

```
npm install
npm run package --prefix apps/vscode
code --install-extension apps/vscode/notoak-0.1.0.vsix
```

Notoak's icon is then in the activity bar, however you installed it. Editors built on VS Code, such as Cursor, install the built file with Install from VSIX in the Extensions view.

To try it without installing it, run it from the copy instead:

```
npm run build --prefix apps/vscode
code --extensionDevelopmentPath="$PWD/apps/vscode"
```

In a Command Prompt, write `%CD%` instead of `$PWD`.

- **New Note**, **Search Notes** and **Refresh** are in the title bar of the Notes list, and in the Command Palette as Notoak: New Note and so on.
- A note saves itself about a second after you stop typing, and when its tab loses focus. Saving keeps one empty line under the title and one line ending at the end.
- **Archive** is on each note, **Restore** on each archived note. Both close the note's tab.
- The folder setting is called Notoak: Folder.

There is no keyboard shortcut to begin with. To set one, open Preferences: Open Keyboard Shortcuts, search for Notoak: New Note and press the keys, for example Shift+Alt+N.

It needs VS Code 1.86 or later, and always uses the notes on your own computer, also in a remote window.

## How your notes are stored

Every note is one plain `.txt` file that you can open in any editor. The first line is the title. After an empty line comes the text:

```
Standup points

- finish the login fix
- ask about the deploy
```

The files are in the `Notoak` folder in your home folder, unless you choose another folder in the settings. The folder is created when you save your first note. A new note's file is named after the date and time you made it, and any `.txt` file you put in the folder yourself is a note too. The list shows the most recently changed note first.

Archiving a note moves it to the `archive` folder inside the notes folder. You can restore it from VS Code. Notoak never deletes a note: to remove one for good, delete its file.

The exact rules are in the [storage contract](packages/note-format/README.md).

What Notoak cannot promise:

- Text typed in the last second before a crash or power cut.
- A save by the Claude Code panel that is cut off half-way. Claude Code does not say that its file write is all-or-nothing.
- A disk that fails, or a file changed or deleted by you, another program or a cloud-drive client.
- Unsaved text in VS Code if you have turned off the editor's backup of unsaved files.

## Privacy

- Your notes are files in a local folder. Notoak never uploads them, has no account and collects nothing.
- If you put the folder inside a cloud-drive folder, that provider syncs it. Notoak plays no part in that and makes no promise about it.
- While running, Notoak makes no network request. Installing and updating it go through the stores and GitHub, and use the network.
- In Claude Code, the panel and its command start no model turn, register no tool and change nothing the model is told. The reply to `/note` is display-only and never contains note text.
- A Claude Code mod is not sandboxed: it runs with your own access. It can read and write files, start processes, make network requests and see prompts and tool calls. Notoak's mod uses only reading, writing and listing files in the notes folder, its pane and its one button, its one command, its session state, its own store, its one setting, and the home-folder environment variable.
- The VS Code extension shows no custom page, so nothing can run a note's content.

What is not promised: Claude Code can read any file it is allowed to read. If you ask it about a note, or keep the notes folder inside a project, it can read your notes like any other file. The default folder is outside every project for this reason.

## What Notoak does not do

- Formatting, tick-box checklists, images and attachments.
- Lists that continue when you press Enter.
- Deleting a note for good from inside Notoak.
- Restoring a note from the Claude Code panel.
- Folders, labels, colours, pinning and reminders.
- Sync between computers by Notoak itself.
- VS Code for the Web, and ordinary Claude chat.
- Notes kept inside a project folder as a feature.
- Good performance beyond about a thousand notes.

Known limits of version 1:

- In VS Code a note's tab is labelled with its file name, a date and time, not its title. The list shows the title.
- In VS Code a new note's first tab is not a plain file to the editor: _Reveal in File Explorer_ is missing on it until you open the note from the list.
- In VS Code a file that already had a byte-order mark keeps it.
- VS Code turns Notoak off in Restricted Mode, in a window whose folder you have not marked as trusted.
- If you use only the Claude Code panel, each archived note leaves an empty file behind, until you run the VS Code extension on the folder or remove the files by hand.
- The Claude Code pane shows in the terminal, in local sessions of the desktop app's Code tab, and in the VS Code chat panel. It does not show in remote sessions of the desktop app.

## What the first days of use taught

Before release, Notoak was used for real notes on four days, 6 to 9 December 2026, with the Claude Code panel and VS Code on one folder. Nothing awkward came up and nothing needed a fix.

## Licence

[MIT](LICENSE)
