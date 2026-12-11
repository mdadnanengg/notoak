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
3. **What it does not do yet:** the out-of-scope list of the tracker in a person's words, and the needs of sync: Git 2.38 or later, `gh` only for creating a repository, not in VS Code for the Web, not from the Claude Code panel.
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
