# Notoak part 4: distribution preparation (packages and listings, without publishing)

> **Version 0.1.** This document specifies Notoak 0.1 and is kept as it was. Version 0.2 is specified in [10-tracker.md](10-tracker.md) and the documents after it.

**Issue:** [#5](https://github.com/mdadnanengg/notoak/issues/5) · **Priority:** medium · **Blocked by:** #4 · **Tracker:** [#1](https://github.com/mdadnanengg/notoak/issues/1) · **Wave 4:** starts when #4 is merged.

## Summary

Make both interfaces installable from a package, and prepare everything the two stores and the plugin source need. **Nothing becomes public in this part.** Publishing is the last step of #6, after the release check, because a store listing is public and cannot be taken back cleanly.

## Scope

- `.claude-plugin/marketplace.json`.
- In `apps/vscode/`: `README.md`, `CHANGELOG.md`, `icon.png`, `LICENSE`, and the publishing fields of `package.json`.
- Install steps in the repository's `README.md`.

## Current behavior

After #4 both interfaces work when run from the repository. Nobody can install them without the source, and there is no store icon, listing or changelog.

## Expected behavior

Decisions in the tracker that apply: Distribution, No network at run time, Cost and licence.

### What the platforms require

Checked against the official documentation of both.

| Fact | Consequence |
|---|---|
| A plugin source is a `.claude-plugin/marketplace.json` with a name, an owner and a list of plugins. A plugin's source may be a relative path to a sub-folder of the same repository | The entry points at `./apps/claude-code` |
| A private repository can be a plugin source for anyone with access to it | Installing can be tried before the repository is public |
| The VS Code package needs a `publisher`, and a `LICENSE` file at the root of the extension | `apps/vscode/LICENSE` is a copy of the root licence |
| The extension's own icon may not be an SVG | `apps/vscode/icon.png` |
| Images in the listing's README and changelog must load from `https` addresses | The listing's screenshot shows only after the repository is public |
| The Marketplace's personal access tokens are being retired on 1 December 2026 | The way to authenticate is confirmed at the time, not assumed (question 13) |

### The Claude Code mod

- `.claude-plugin/marketplace.json` names the plugin source and has one plugin entry, `notoak`, pointing at `./apps/claude-code`.
- Install is tried two ways without publishing anything: from the local folder, and from the private repository on a second machine or a clean profile.
- The README gives the steps for the terminal and for the desktop app, written from what was actually done.

### The VS Code extension

- `apps/vscode/package.json` is complete for both stores: publisher, display name `Notoak`, a description of at most 100 characters, categories, keywords, repository, icon, licence, and the lowest supported editor version from question 9.
- The package is built with the standard packaging tool, `@vscode/vsce`, a pinned development dependency: `npm run package --prefix apps/vscode` writes `apps/vscode/notoak-0.1.0.vsix`, which is never committed. It holds only what runs: the bundled script, the activity-bar icon, the store icon, the listing README, the changelog and the licence. The two screenshots are in `apps/vscode/images/` and are left out of it.
- The publisher is `mdadnanengg`, the owner's GitHub name. It is **not final** until the owner has created the Marketplace publisher and the Open VSX namespace with that exact ID, in #6.
- The packaged file is installed by hand in VS Code and in Cursor.
- **Accounts:** the owner creates the Marketplace publisher and claims the Open VSX namespace. Any credential is entered by the owner when publishing and never appears in a file, a workflow or a commit.

### Publishing route (decided in [#21](https://github.com/mdadnanengg/notoak/issues/21), after this part)

Nothing in this part publishes. When the owner decides to, the route is:

- **VS Code Marketplace, by a workflow the owner starts by hand.** `.github/workflows/publish.yml` runs only on `workflow_dispatch`, and only from `main`. Its one job has read-only contents and `id-token: write`, runs `npm run check`, builds the package with the `package` script, keeps the `.vsix` as a workflow artifact and publishes that file with `vsce publish --oidc --packagePath`. It holds no secret: the Marketplace's own trusted-publishing policy decides which repository and file may publish, so there is no stored token to leak or expire. Checked on 2026-12-09 against the [Marketplace's publishing documentation](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and the pinned `@vscode/vsce` 4.1.1, which has the `--oidc` option and supports GitHub Actions only.
- **The policy, created by the owner** on the publisher's manage page under Trusted Publishing: repository owner `mdadnanengg`, repository `notoak`, workflow `publish.yml`, no environment. For a private repository the workflow must run within 48 hours of creating the policy; the first successful run activates it.
- **Open VSX, by the owner's hand.** The owner downloads the workflow's `.vsix` artifact and runs `npx ovsx publish <file>.vsix -p <token>`, typing the token. The token is never stored, not in a repository secret either, so Open VSX gets the same file the Marketplace got.

### `apps/vscode/README.md`, the store listing

The stores show this file, not the repository's README. It stands on its own and stays short: one line on what Notoak is; the two screenshots described under Design; how notes are stored; the privacy statement in two sentences, including that Notoak itself makes no network request while running; what it does not do; a link to the repository.

### Design

- **Store icon:** `apps/vscode/icon.png`, 128 pixels, the same mark as the activity-bar icon from #4, in colour on a plain background, with no text.
- **Screenshots:** two, of the real side bar with made-up notes: a dark theme showing the icon in the activity bar, both lists and a note open in a tab; and a light theme with Search Notes open. The listing README shows both by relative path; the `package` script tells the packaging tool the repository's address for images (`--baseImagesUrl`), so the package carries `https` addresses, which load only once the repository is public.
- **Listing words** follow "Words on screen" in the tracker for anything that names a control.

## Testing

| What | How |
|---|---|
| The plugin source | On a clean Claude Code profile: add the repository as a plugin source, install, run `/note` |
| The package's contents | List the files in the packaged extension and compare with the list above |
| Installing the package | By hand in a clean VS Code profile and a clean Cursor profile; create, archive and restore a note in each |
| No secrets | Search the repository and its history for tokens and keys |
| The install steps | Follow the README from an empty folder, exactly as written |

## Acceptance criteria

- [ ] The repository is still private and nothing was published to any store.
- [ ] From a clean Claude Code profile, adding the repository as a plugin source and installing gives a working `/note`.
- [ ] `claude plugin validate . --strict` passes at the repository root.
- [ ] The packaged extension installs by hand in a clean VS Code profile and a clean Cursor profile, and a note can be saved in each.
- [ ] The package's file list contains no source, test, sample note or configuration file, and does contain the licence.
- [ ] The package's lowest supported editor version is at least 1.74 and no higher than the version Cursor is built on.
- [ ] No credential appears in any file, commit or workflow.
- [ ] Both screenshots show only made-up notes.
- [ ] Every install step in the README was performed exactly as written.
- [ ] Questions 12 to 14 in the tracker are answered in a comment on this issue.
- [ ] The tracker's "no private information" criterion holds for this change.

## Out of scope

- Publishing to either store, and making the repository public (#6, #21).
- Running the publishing workflow, or storing any token as a repository secret. Open VSX is never published from a workflow.
- Telemetry or usage counting of any kind.
