// Real git for the sync tests: one bare repository as the host and notes folders as computers, all in
// the system's temporary folder and removed afterwards. Git reads a settings file of the tests' own
// instead of the person's global and system settings, which are never read or changed.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, expect } from "vitest";

import { kindOf } from "../../src/format";
import { firstRun, run, type Options } from "../../src/sync/run";
import { init } from "../../src/sync/setup";

const globalFiles = [
  join(homedir(), ".gitconfig"),
  join(homedir(), ".config", "git", "config"),
];
const globalSettings = () =>
  globalFiles.map((path) =>
    existsSync(path) ? readFileSync(path, "utf8") : undefined,
  );
const globalBefore = globalSettings();

export const root = mkdtempSync(join(tmpdir(), "notoak-sync-"));
const settings = join(root, "settings");
// The tests' host is a folder, and the sign-in test's host is plain http: both are refused by the
// engine unless the person's own settings allow them, as these do.
writeFileSync(
  settings,
  '[protocol "file"]\n\tallow = always\n[protocol "http"]\n\tallow = always\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = settings;
process.env.GIT_CONFIG_NOSYSTEM = "1";

let count = 0;
const devices = new Map<string, string>();

afterEach(() => {
  for (const folder of devices.keys()) {
    for (const [path, text] of Object.entries(notes(folder))) {
      expect(text, `${folder} ${path}`).not.toMatch(
        /^(<{7,}|>{7,}|={7,})( |\r?$)/m,
      );
    }
  }
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  expect(globalSettings()).toEqual(globalBefore);
});

// Plain git, for what a test does by hand. It never looks above the folder it is given.
export function git(folder: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(folder) },
  }).trim();
}

export function host(): string {
  const path = join(root, `host-${++count}.git`);
  execFileSync("git", ["init", "-q", "--bare", path]);
  return path;
}

export function folder(name: string): string {
  const path = join(root, `${name}-${++count}`);
  mkdirSync(path);
  return path;
}

// A notes folder with these notes, set up for sync against `hostPath` and after its first run.
export async function computer(
  hostPath: string,
  device: string,
  start: Record<string, string> = {},
) {
  const path = folder(device);
  for (const [name, text] of Object.entries(start)) put(path, name, text);
  expect(await init(path)).toBeUndefined();
  // A folder as the address, which `attach` refuses by design, so it is set by hand.
  git(path, "config", "remote.origin.url", hostPath);
  devices.set(path, device);
  expect(await firstRun(path, { device })).toMatchObject({ state: "synced" });
  return path;
}

export function sync(path: string, options: Options = {}) {
  return run(path, { device: devices.get(path), ...options });
}

export function put(path: string, name: string, text: string | Buffer) {
  mkdirSync(dirname(join(path, name)), { recursive: true });
  writeFileSync(join(path, name), text);
}

export function read(path: string, name: string): string {
  return readFileSync(join(path, name), "utf8");
}

// Every note and archived note in a folder, by path with `/`.
export function notes(path: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(snapshot(path))
      .filter(([name]) => kindOf(name))
      .map(([name, bytes]) => [
        name,
        Buffer.from(bytes, "base64").toString("utf8"),
      ]),
  );
}

// Every file in a folder outside `.git`, as base64, to show a folder is byte for byte the same.
export function snapshot(path: string, prefix = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(join(path, prefix), {
    withFileTypes: true,
  })) {
    const name = prefix + entry.name;
    if (name === ".git") continue;
    if (entry.isDirectory()) Object.assign(files, snapshot(path, `${name}/`));
    else files[name] = readFileSync(join(path, name)).toString("base64");
  }
  return files;
}

// The notes on the host's branch.
export function hostNotes(
  hostPath: string,
  branch = "main",
): Record<string, string> {
  const listed = git(hostPath, "ls-tree", "-r", "--name-only", "-z", branch);
  return Object.fromEntries(
    listed
      .split("\0")
      .filter(Boolean)
      .map((name) => [
        name,
        execFileSync("git", ["show", `${branch}:${name}`], {
          cwd: hostPath,
          encoding: "utf8",
        }),
      ]),
  );
}
