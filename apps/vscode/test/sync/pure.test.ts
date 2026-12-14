// The parts of sync that need no git: the second version's name, the address check, what git's
// messages mean, hiding passwords, the version check, and the rule that keeps vscode out of sync.

import { join } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

import { addressOk, meaningOf, redact, versionOk } from "../../src/sync/git";
import { secondName } from "../../src/sync/run";

describe("second version's name", () => {
  test("beside the note, from the device", () => {
    expect(secondName("Standup.txt", "desk", new Set())).toBe(
      "Standup (from desk).txt",
    );
    expect(secondName("work/a/n.txt", "desk", new Set())).toBe(
      "work/a/n (from desk).txt",
    );
  });

  test("a taken name gets 2, 3, compared without regard to case", () => {
    const inUse = new Set(["n (from desk).txt", "N (FROM DESK) 2.txt"]);
    expect(secondName("n.txt", "desk", inUse)).toBe("n (from desk) 3.txt");
  });

  test("the device follows the file-name rule", () => {
    expect(secondName("n.txt", "my:pc / home", new Set())).toBe(
      "n (from my pc home).txt",
    );
    expect(secondName("n.txt", "", new Set())).toBe(
      "n (from another device).txt",
    );
    expect(secondName("n.txt", "CON", new Set())).toBe(
      "n (from another device).txt",
    );
  });
});

describe("repository address", () => {
  test.each([
    "https://github.com/me/notes.git",
    "ssh://git@example.com:2222/me/notes.git",
    "git@github.com:me/notes.git",
  ])("accepts %s", (address) => expect(addressOk(address)).toBe(true));

  test.each([
    "-oProxyCommand=calc",
    "--upload-pack=touch x",
    "ext::sh -c touch% x",
    "ext::calc",
    "fd::17",
    "file:///srv/notes.git",
    "/srv/notes.git",
    "C:\\notes.git",
    "http://example.com/notes.git",
    "git://example.com/notes.git",
    "https://me:token@example.com/notes.git",
    "https://made-up-token@github.com/me/notes.git",
    "https://me@example.com/notes.git",
    "HTTPS://me@example.com/notes.git",
    "https://CORP\\me:made-up@example.com/notes.git",
    "https://made/up@example.com/notes.git",
    "https://me:1/made-up@example.com/notes.git",
    "ssh://-oProxyCommand=calc/notes.git",
    "ssh://-me@example.com/notes.git",
    "example.com:notes.git",
    "me@-host:notes.git",
    "me@host:-notes.git",
    "https://example.com/notes.git\n",
    "",
  ])("refuses %j", (address) => expect(addressOk(address)).toBe(false));
});

describe("what git's message means", () => {
  test.each([
    [
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
      "sign-in",
    ],
    [
      "remote: Invalid username or password.\nfatal: Authentication failed for 'https://x/'",
      "sign-in",
    ],
    [
      "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.",
      "sign-in",
    ],
    [
      "Host key verification failed.\nfatal: Could not read from remote repository.",
      "sign-in",
    ],
    [
      "fatal: unable to access 'https://x/': The requested URL returned error: 403",
      "sign-in",
    ],
    [
      "remote: Repository not found.\nfatal: repository 'https://github.com/me/x.git/' not found",
      "missing",
    ],
    ["fatal: '/srv/x.git' does not appear to be a git repository", "missing"],
    [
      "fatal: unable to access 'https://x/': Could not resolve host: x",
      "offline",
    ],
    [
      "fatal: unable to access 'http://127.0.0.1:1/': Failed to connect to 127.0.0.1 port 1",
      "offline",
    ],
    ["ssh: connect to host x port 22: Connection timed out", "offline"],
    ["git timed out after 120 seconds", "offline"],
    ["fatal: Unable to create '/n/.git/index.lock': File exists.", "other"],
  ])("%j is %s", (message, reason) => expect(meaningOf(message)).toBe(reason));

  test("an address's password is never shown", () => {
    const message =
      "fatal: Authentication failed for 'https://me:ghp_secret@github.com/me/x.git/'";
    expect(redact(message)).toBe(
      "fatal: Authentication failed for 'https://github.com/me/x.git/'",
    );
  });
});

test("git 2.38 or later", () => {
  expect(versionOk("git version 2.37.9")).toBe(false);
  expect(versionOk("git version 2.38.0")).toBe(true);
  expect(versionOk("git version 2.56.1.windows.2")).toBe(true);
  expect(versionOk("git version 3.0.0")).toBe(true);
  expect(versionOk("")).toBe(false);
});

test("the lint rule fails a sync file that imports vscode", async () => {
  const eslint = new ESLint({ cwd: join(import.meta.dirname, "../../../..") });
  const lint = (filePath: string) =>
    eslint.lintText(
      'import * as vscode from "vscode";\nexport const a = vscode;\n',
      { filePath },
    );
  const [inSync] = await lint("apps/vscode/src/sync/x.ts");
  expect(inSync?.messages.map(({ ruleId }) => ruleId)).toContain(
    "no-restricted-imports",
  );
  const [outside] = await lint("apps/vscode/src/x.ts");
  expect(outside?.messages.map(({ ruleId }) => ruleId)).not.toContain(
    "no-restricted-imports",
  );
});
