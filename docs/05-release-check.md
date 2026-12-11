# Notoak part 5: release check and publishing

> **Version 0.1.** This document specifies Notoak 0.1 and is kept as it was. Version 0.2 is specified in [10-tracker.md](10-tracker.md) and the documents after it.

**Issue:** [#6](https://github.com/mdadnanengg/notoak/issues/6) · **Priority:** low · **Blocked by:** #5 · **Tracker:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Wave 5:** starts when #5 is merged. This is the last part.

## Summary

Prove the two interfaces work together on one folder in real use, prove the protections against losing a note, prove the privacy statements, and only then publish. Publishing is optional, the owner's decision, and the owner's own steps.

## Scope

- Fixes found while checking, each in the interface that caused it.
- The final pass of the repository's `README.md`.
- Publishing, if the owner decides to.

## Current behavior

Each interface was checked on its own as it was built, and both install from packages. They have not been used side by side on one folder for any length of time, and nothing is public.

## Expected behavior

Decisions in the tracker that apply: Protecting notes, Removing a note, Restoring a note, No network at run time, Distribution.

### 1. Integration

1. **A week on one folder.** Both interfaces point at the same folder and are used for real notes for seven days. Anything awkward becomes a fix, or a line in the README.
2. **Both at once.** Open the same note in both, change it in each, save in each. Every typed line must be in a file afterwards.
3. **Two new notes at the same moment,** one from each interface. Both files exist.
4. **Other programs.** Add and change notes with a plain text editor while both interfaces are open.
5. **A cloud-drive folder.** Put the notes folder inside a synced folder and repeat a create, an edit and an archive from each interface on two computers, or on one computer with syncing paused and resumed. A conflict copy made by the provider must show up as a note, not vanish.
6. **Archiving across interfaces.** A note archived in the Claude Code panel appears under Archived Notes in VS Code, and its empty original is removed once it is more than a minute old. A note archived in VS Code leaves the panel's list. A restored note returns to both.

### 2. Protecting notes from loss

7. Work through every row of the "Protecting notes from loss" table in the tracker, in the interface each row names, and record the result of each.
8. Confirm the "cannot promise" list in the README matches the tracker's, word for word in meaning.
9. Search the code of both interfaces for any call that removes a file or writes an empty one. The only ones allowed are: step 3 of the panel's Archive, and the VS Code extension's cleanup.

### 3. Privacy

10. With Claude Code's debug log on, add, search, edit and archive notes in the panel. The log shows no model request caused by Notoak.
11. With the editor's developer tools open, use every Notoak command. The network list shows no request from the extension.
12. Confirm the README's privacy section matches the tracker, including what is not promised and the distinction between run time and installing.

### 4. Final README and sweep

13. Install steps as verified in #5; the "does not do" and "known limits" lists match what is really missing; a short section on what the week of use taught.
14. A sweep of files, commit messages and issue text against the tracker's "no private information" criterion.

### 5. Publishing, by the owner

Only after sections 1 to 4 pass, and only if the owner decides to. The route is in "Publishing route" of `docs/04-publishing.md`. In this order, because each step depends on the one before:

1. Make the repository public.
2. Publish the extension to the VS Code Marketplace: the owner starts the `publish` workflow by hand from the Actions tab, on `main`, after creating the trusted-publishing policy.
3. Publish the same version to Open VSX: the owner downloads the workflow's `.vsix` artifact and runs `npx ovsx publish <file>.vsix -p <token>`, typing the token.
4. Check both listings: name, icon, description and images all show.
5. Confirm the mod installs from the now-public plugin source.

## Testing

This whole part is testing. Its record is a comment on the issue with one line per numbered step above: what was done, on which system, and the result.

## Acceptance criteria

- [ ] Seven days of notes exist in one folder, written from both interfaces.
- [ ] After the both-at-once test, every line typed in either interface is present in a file in the folder.
- [ ] After the same-moment test, two files exist with different names.
- [ ] Notes added and changed in a plain text editor appear and change in both interfaces.
- [ ] The cloud-drive test produced no missing note, and any conflict copy is visible as a note.
- [ ] Every row of the "Protecting notes from loss" table has a recorded result, and each ended with the text in a file.
- [ ] The code search found no removal of a file with text in it, and no empty write other than the two allowed.
- [ ] The debug log shows no model request during the panel session, and the extension made no network request.
- [ ] `npm run check`, `claude plugin validate . --strict` and `claude plugin test apps/claude-code` all pass on `main`.
- [ ] The repository matches "Repository structure" in the tracker.
- [ ] The sweep passes the tracker's "no private information" criterion.
- [ ] If the owner publishes: both stores show the same version, name, icon and description, with images loading, and the mod installs from the public repository.
- [ ] If the owner does not publish: this issue says so, and the repository stays private.

## Out of scope

- Announcing the release.
- Listing the mod in any directory beyond the repository itself.
- New features suggested by the week of use; each becomes its own issue.
