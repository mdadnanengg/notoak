# Notoak part 1: foundation (storage contract, shared fixtures, repository basics)

> **Version 0.1.** This document specifies Notoak 0.1 and is kept as it was. Version 0.2 is specified in [10-tracker.md](10-tracker.md) and the documents after it.

**Issue:** [#2](https://github.com/mdadnanengg/notoak/issues/2) · **Priority:** high · **Blocked by:** none · **Tracker:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Wave 1:** starts now; every other part waits for this one.

## Summary

Everything both interfaces are built against, and nothing that runs: the storage contract as its own document, a set of sample notes that pins every rule of the contract down, and the repository's basic files.

## Scope

- `packages/note-format/README.md`: the storage contract, moved out of the tracker so it exists once.
- `packages/note-format/fixtures/`: sample notes and the answer sheet.
- `README.md`, `LICENSE`, `.gitignore`, `.gitattributes`, `.prettierignore`, `package.json`.

No application code.

## Current behavior

The repository holds the six specification documents in `docs/` and nothing else. The storage contract is a section of [00-tracker.md](00-tracker.md).

## Expected behavior

Decisions in the tracker that apply: Name, What a note is, Where notes live, Source of truth, Code shared between interfaces, Cost and licence, the Technology table, and the whole storage contract.

After this part the repository is:

```
notoak/
├── docs/                         unchanged, except the tracker's contract section becomes a link
├── packages/
│   └── note-format/
│       ├── README.md
│       └── fixtures/
│           ├── notes/
│           │   ├── 20260101-090000-000.txt
│           │   ├── 20260102-090000-000.txt
│           │   ├── 20260103-090000-000.txt
│           │   ├── 20260104-090000-000.txt
│           │   ├── 20260105-090000-000.txt
│           │   ├── 20260106-090000-000.txt
│           │   ├── 20260107-090000-000.txt
│           │   └── archive/
│           │       └── 20251201-090000-000.txt
│           └── expected.json
├── README.md
├── LICENSE
├── package.json
├── .gitignore
├── .gitattributes
└── .prettierignore
```

### The storage contract document

`packages/note-format/README.md` is the "storage contract (version 1)" section of the tracker, moved here word for word: folder, files, reading, writing, order and search, conflict handling, archive and restore, error handling, compatibility. It starts with the version number and one line saying that a change goes through issue #1 and updates the fixtures first.

In the same pull request, that section of `docs/00-tracker.md` is replaced by one line linking to this file.

### The sample notes

Made-up notes, each covering one rule of the contract.

| File | Holds | Rule it proves |
|---|---|---|
| `20260101-…` | Title, empty line, a three-line bulleted list | The normal case |
| `20260102-…` | Empty first line, then two lines of text | No title: the shown title is the first line of text |
| `20260103-…` | Title and text with non-English characters, Windows line endings | Unicode, and line endings are kept on a write |
| `20260104-…` | The same shape as the first, starting with a byte-order mark | The mark is dropped and is not part of the title |
| `20260105-…` | Title on line 1 and text straight after on line 2 | The empty second line is optional when reading |
| `20260106-…` | A title only | A title alone is a note; its text is empty |
| `20260107-…` | Only spaces and line endings | Not a note: it must not appear in a list |
| `archive/20251201-…` | A title and one line of text | An archived note: listed as archived, never among the notes, never found by a search |

`expected.json` gives, for every file that is a note: the title, the shown title, the text with `\n` line endings, and its position in the list. It names the file that is not a note and the one that is archived. It gives four searches with the files each must match: a word from a title; the same word in a different letter case; a non-English word; and a word that matches nothing. It gives the exact bytes to write for the note "title `A`, text `b`".

Because the order of a list depends on each file's modified time, `expected.json` also gives the modified time each sample must be set to before a test reads the folder.

### Repository basics

- **`.gitattributes`:** files under `packages/note-format/fixtures/` are stored exactly as written, with no line-ending conversion. Without it, the Windows-line-ending and byte-order-mark samples change on checkout and the tests prove nothing.
- **`.prettierignore`:** the same folder, so the formatter never rewrites a sample.
- **`package.json`:** private, no workspaces, no dependencies at run time. One development dependency, Prettier, and two scripts: `format` and `format:check`. Later parts add ESLint, Vitest and TypeScript here.
- **`LICENSE`:** MIT.
- **`.gitignore`:** operating-system and editor files, `node_modules/`, build output, packaged extension files.

### `README.md`

Sections, in this order:

1. **Title and one line:** `# Notoak`, then one sentence: notes beside your work, as plain text files you own.
2. **What it looks like:** the two layout sketches from the tracker. They stay: #5 put screenshots only in the store listing, `apps/vscode/README.md`.
3. **Install:** two headings, *Claude Code* and *VS Code*, each saying which issue delivers it, until that part fills it in. The Claude Code heading states the minimum version and that it is not available in ordinary Claude chat.
4. **How your notes are stored:** the contract in plain words with one example note, where the folder is, and how archiving works: Notoak never deletes a note, and a note is removed for good only by deleting its file. Links to the contract document.
5. **Privacy:** the "Privacy and security" section of the tracker in plain words, including what is not promised and the note on run time versus installing.
6. **What Notoak does not do,** and its known limits, from the tracker.
7. **Licence:** MIT.

## Testing

Nothing runs yet, so the checks are on the files themselves:

- Read each sample as bytes and confirm what the table says it holds.
- Clone the repository fresh on Windows and on macOS or Linux and compare the samples byte for byte.
- `npm run format:check` passes and reports no change to any sample.
- Parse `expected.json` and confirm it covers every sample, the four searches and the write example.

## Acceptance criteria

- [ ] The repository contains exactly the files in the tree above.
- [ ] `packages/note-format/README.md` holds the whole storage contract and states version 1.
- [ ] The storage contract's text exists in exactly one file; `docs/00-tracker.md` links to it.
- [ ] Read as bytes: the third sample contains carriage returns, the fourth starts with the three bytes of a UTF-8 byte-order mark, and the first contains neither.
- [ ] A fresh clone on Windows and on macOS or Linux gives the same bytes for every sample.
- [ ] `npm run format:check` passes, and running `npm run format` changes no file under `fixtures/`.
- [ ] `expected.json` is valid JSON with an entry for six notes, one file marked as not a note, one archived note, four searches and the write example.
- [ ] Every rule under "Reading", "Writing" and "Order and search" in the contract is exercised by at least one sample or search.
- [ ] `package.json` has no `dependencies` and no `workspaces`.
- [ ] The README has the seven sections above in that order.
- [ ] The tracker's "no private information" criterion holds for this change.

## Out of scope

- Any code that reads or writes a note (#3 and #4).
- ESLint, Vitest, TypeScript and the check workflow (#3).
- Screenshots, an icon and store listings (#5).
