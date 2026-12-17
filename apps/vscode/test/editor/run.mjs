// Starts a test copy of VS Code with Notoak from this folder and runs ./checks.ts in it. The copy is
// downloaded once into apps/vscode/.vscode-test. Its profile, its extensions folder, the notes folder
// and the git host of the sync check are made in a new temporary folder and removed afterwards, so
// the person's own VS Code, settings and notes are never used. Run it with `npm run test:editor`.

import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { runTests } from "@vscode/test-electron";
import { build } from "esbuild";

const extension = resolve(import.meta.dirname, "../..");
const cache = join(extension, ".vscode-test");
const root = mkdtempSync(join(tmpdir(), "notoak-editor-"));
const notes = join(root, "notes");
const user = join(root, "user");
const host = join(root, "host.git");
const gitSettings = join(root, "gitconfig");
// Notoak takes only https and ssh addresses. This one, on a domain that never resolves, is turned
// into the local host by git settings that only the test copy of VS Code reads.
const address = "https://notoak-test.invalid/notes.git";

// A flat notes folder as version 0.1 left it, written five minutes ago: date names, one titled name
// and an empty file.
const flat = {
  "20240101-090000-000.txt": "First old note\n\nwritten by 0.1\n",
  "20240102-100000-000.txt": "Second old note\n\nalso by 0.1\n",
  "Shopping.txt": "Shopping\n\nbread\n",
};
const empty = join(notes, "20240103-110000-000.txt");

try {
  mkdirSync(notes);
  const old = new Date(Date.now() - 5 * 60_000);
  for (const [path, text] of [
    ...Object.entries(flat).map(([name, text]) => [join(notes, name), text]),
    [empty, ""],
  ]) {
    writeFileSync(path, text);
    utimesSync(path, old, old);
  }

  mkdirSync(join(user, "User"), { recursive: true });
  writeFileSync(
    join(user, "User", "settings.json"),
    JSON.stringify({
      "notoak.folder": notes,
      // Two new notes in a row each keep a tab of their own.
      "workbench.editor.enablePreview": false,
      "workbench.startupEditor": "none",
      "update.mode": "none",
      "telemetry.telemetryLevel": "off",
    }),
  );

  const hostUrl = `file:///${host.replaceAll("\\", "/").replace(/^\//, "")}`;
  writeFileSync(
    gitSettings,
    `[protocol "file"]\n\tallow = always\n[url "${hostUrl}"]\n\tinsteadOf = ${address}\n`,
  );
  const gitEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: gitSettings,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  execFileSync("git", ["init", "-q", "--bare", host], { env: gitEnv });

  // Built inside the extension's folder: the checks then share the extension's vscode API object.
  await build({
    entryPoints: [join(import.meta.dirname, "checks.ts")],
    outfile: join(cache, "checks.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    external: ["vscode"],
  });

  await runTests({
    version: "stable",
    cachePath: cache,
    extensionDevelopmentPath: extension,
    extensionTestsPath: join(cache, "checks.js"),
    extensionTestsEnv: {
      GIT_CONFIG_GLOBAL: gitSettings,
      GIT_CONFIG_NOSYSTEM: "1",
      NOTOAK_TEST_NOTES: notes,
      NOTOAK_TEST_HOST: host,
      NOTOAK_TEST_ADDRESS: address,
      NOTOAK_TEST_FLAT: JSON.stringify(flat),
      NOTOAK_TEST_EMPTY: empty,
    },
    launchArgs: [
      `--user-data-dir=${user}`,
      `--extensions-dir=${join(root, "extensions")}`,
      "--disable-extensions",
      "--skip-welcome",
      "--skip-release-notes",
    ],
  });
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
