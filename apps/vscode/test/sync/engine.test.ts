// The sync engine against real git: one test per row of the case table and the pause table in
// docs/15-sync-engine.md, the stopped runs, the lock and the setup functions.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";

import { firstRun, type Options } from "../../src/sync/run";
import { attach, init } from "../../src/sync/setup";
import {
  computer,
  folder,
  git,
  host,
  hostNotes,
  notes,
  put,
  read,
  root,
  snapshot,
  sync,
} from "./helper";

vi.setConfig({ testTimeout: 60_000 });

const TEN = Array.from({ length: 10 }, (_, n) => `line ${n + 1}`);
const text = (lines: string[]) => `${lines.join("\n")}\n`;
const changed = (line: number, to: string) =>
  text(TEN.map((old, n) => (n === line ? to : old)));

async function pair(start: Record<string, string> = { "n.txt": text(TEN) }) {
  const hostPath = host();
  const a = await computer(hostPath, "laptop", start);
  const b = await computer(hostPath, "desk");
  return { hostPath, a, b };
}

async function synced(path: string, options: Options = {}) {
  const result = await sync(path, options);
  expect(result).toMatchObject({ state: "synced" });
  return result;
}

describe("cases", () => {
  test("nothing changed anywhere: no commit, synced", async () => {
    const { hostPath, a } = await pair();
    const before = [
      git(a, "rev-parse", "HEAD"),
      git(hostPath, "rev-parse", "main"),
    ];
    await synced(a);
    expect([
      git(a, "rev-parse", "HEAD"),
      git(hostPath, "rev-parse", "main"),
    ]).toEqual(before);
  });

  test("changed here only: committed and pushed", async () => {
    const { hostPath, a } = await pair();
    put(a, "n.txt", changed(0, "here"));
    await synced(a);
    expect(hostNotes(hostPath)["n.txt"]).toBe(changed(0, "here"));
    expect(git(a, "status", "--porcelain")).toBe("");
  });

  test("changed there only: the files here are updated", async () => {
    const { a, b } = await pair();
    put(b, "n.txt", changed(0, "there"));
    put(b, "work/new.txt", "new\n");
    await synced(b);
    await synced(a);
    expect(notes(a)).toEqual({
      "n.txt": changed(0, "there"),
      "work/new.txt": "new\n",
    });
  });

  test("different notes changed on both sides: both changes kept", async () => {
    const { a, b } = await pair({ "n.txt": text(TEN), "m.txt": text(TEN) });
    put(a, "n.txt", changed(0, "a"));
    put(b, "m.txt", changed(0, "b"));
    await synced(a);
    await synced(b);
    await synced(a);
    const both = { "n.txt": changed(0, "a"), "m.txt": changed(0, "b") };
    expect(notes(a)).toEqual(both);
    expect(notes(b)).toEqual(both);
  });

  test("one note changed on both sides, different lines: joined by git", async () => {
    const { a, b } = await pair();
    put(a, "n.txt", changed(0, "a"));
    put(b, "n.txt", changed(8, "b"));
    await synced(a);
    const result = await synced(b);
    expect(result.twoVersions).toEqual([]);
    const joined = text(
      TEN.map((old, n) => (n === 0 ? "a" : n === 8 ? "b" : old)),
    );
    expect(notes(b)).toEqual({ "n.txt": joined });
    await synced(a);
    expect(notes(a)).toEqual({ "n.txt": joined });
  });

  test("one note changed on both sides, the same lines: this computer's stays, the other beside it", async () => {
    const { hostPath, a, b } = await pair();
    put(a, "n.txt", changed(4, "laptop's line"));
    put(b, "n.txt", changed(4, "desk's line"));
    await synced(b);
    const result = await synced(a);
    expect(result.twoVersions).toEqual([
      { note: "n.txt", copy: "n (from desk).txt" },
    ]);
    const both = {
      "n.txt": changed(4, "laptop's line"),
      "n (from desk).txt": changed(4, "desk's line"),
    };
    expect(notes(a)).toEqual(both);
    expect(hostNotes(hostPath)).toEqual(both);
    await synced(b);
    expect(notes(b)).toEqual(both);
  });

  test("a note removed on one side and edited on the other: the edited note is kept", async () => {
    const start = {
      "n.txt": text(TEN),
      "m.txt": text(TEN),
      "k.txt": text(TEN),
    };
    const { a, b } = await pair(start);
    rmSync(join(a, "n.txt"));
    put(a, "m.txt", changed(0, "a"));
    put(b, "n.txt", changed(0, "b"));
    rmSync(join(b, "m.txt"));
    await synced(a);
    await synced(b);
    await synced(a);
    const kept = {
      "n.txt": changed(0, "b"),
      "m.txt": changed(0, "a"),
      "k.txt": text(TEN),
    };
    expect(notes(a)).toEqual(kept);
    expect(notes(b)).toEqual(kept);
  });

  test("the same new file name on both sides: both kept, the arriving one renamed", async () => {
    const { a, b } = await pair();
    put(a, "new.txt", "from the laptop\n");
    put(b, "new.txt", "from the desk\n");
    await synced(b);
    await synced(a);
    expect(notes(a)).toMatchObject({
      "new.txt": "from the laptop\n",
      "new (from desk).txt": "from the desk\n",
    });
  });

  test("a note moved on one side and edited on the other: the edit follows it, else both kept", async () => {
    const { a, b } = await pair({ "n.txt": text(TEN), "o.txt": text(TEN) });
    mkdirSync(join(a, "work"));
    renameSync(join(a, "n.txt"), join(a, "work/n.txt"));
    // Moved and rewritten: git can no longer tell it is the same note.
    renameSync(join(a, "o.txt"), join(a, "work/o.txt"));
    put(a, "work/o.txt", "all new\n");
    put(b, "n.txt", changed(3, "edited"));
    put(b, "o.txt", changed(3, "edited"));
    await synced(a);
    await synced(b);
    expect(notes(b)).toEqual({
      "work/n.txt": changed(3, "edited"),
      "o.txt": changed(3, "edited"),
      "work/o.txt": "all new\n",
    });
  });

  test("a note moved to a different name on each side, the same line changed: each name keeps its side's text", async () => {
    const { a, b } = await pair();
    rmSync(join(a, "n.txt"));
    put(a, "a/n.txt", changed(4, "laptop's line"));
    rmSync(join(b, "n.txt"));
    put(b, "b/n.txt", changed(4, "desk's line"));
    await synced(b);
    await synced(a);
    await synced(b);
    const both = {
      "a/n.txt": changed(4, "laptop's line"),
      "b/n.txt": changed(4, "desk's line"),
    };
    expect(notes(a)).toEqual(both);
    expect(notes(b)).toEqual(both);
  });

  test("a note moved to a different name on each side, different lines changed: both names hold the joined text", async () => {
    const { a, b } = await pair();
    rmSync(join(a, "n.txt"));
    put(a, "a/n.txt", changed(0, "laptop's line"));
    rmSync(join(b, "n.txt"));
    put(b, "b/n.txt", changed(9, "desk's line"));
    await synced(b);
    await synced(a);
    await synced(b);
    const joined = text(
      TEN.map((line, n) =>
        n === 0 ? "laptop's line" : n === 9 ? "desk's line" : line,
      ),
    );
    const both = { "a/n.txt": joined, "b/n.txt": joined };
    expect(notes(a)).toEqual(both);
    expect(notes(b)).toEqual(both);
  });

  test("a folder renamed on one side, a note in it renamed on the other, the same line changed: each name keeps its side's text", async () => {
    const { a, b } = await pair({ "d/a.txt": text(TEN), "d/o.txt": "o\n" });
    renameSync(join(a, "d"), join(a, "e"));
    put(a, "e/a.txt", changed(0, "laptop's line"));
    rmSync(join(b, "d/a.txt"));
    put(b, "d/b.txt", changed(0, "desk's line"));
    await synced(b);
    await synced(a);
    await synced(b);
    const kept = {
      "e/a.txt": changed(0, "laptop's line"),
      "d/b.txt": changed(0, "desk's line"),
      "e/o.txt": "o\n",
    };
    expect(notes(a)).toEqual(kept);
    expect(notes(b)).toEqual(kept);
  });

  test("notes of one folder moved to two folders on one side, a note added to that folder on the other: synced", async () => {
    const { a, b } = await pair({ "d/a.txt": "a\n", "d/o.txt": "o\n" });
    mkdirSync(join(a, "e"));
    mkdirSync(join(a, "f"));
    renameSync(join(a, "d/a.txt"), join(a, "e/a.txt"));
    renameSync(join(a, "d/o.txt"), join(a, "f/o.txt"));
    put(b, "d/n.txt", "n\n");
    await synced(b);
    await synced(a);
    await synced(b);
    const kept = { "e/a.txt": "a\n", "f/o.txt": "o\n", "d/n.txt": "n\n" };
    expect(notes(a)).toEqual(kept);
    expect(notes(b)).toEqual(kept);
  });

  test("a note moved to a different name on each side, the same line changed, and a new note at one of them: nothing lost, either side first", async () => {
    for (const first of ["laptop", "desk"]) {
      const { a, b } = await pair();
      rmSync(join(a, "n.txt"));
      put(a, "c.txt", changed(0, "laptop's line"));
      rmSync(join(b, "n.txt"));
      put(b, "d.txt", changed(0, "desk's line"));
      put(b, "c.txt", "desk's new note\n");
      const [one, two] = first === "laptop" ? [a, b] : [b, a];
      await synced(one);
      await synced(two);
      await synced(one);
      expect(notes(a), first).toEqual(notes(b));
      expect(Object.values(notes(a)).sort(), first).toEqual(
        [
          changed(0, "laptop's line"),
          changed(0, "desk's line"),
          "desk's new note\n",
        ].sort(),
      );
      expect(notes(a)["d.txt"], first).toBe(changed(0, "desk's line"));
    }
  });

  test("two notes moved onto one name, one of the moves joined cleanly by git: no edit lost, either side first", async () => {
    const B = Array.from({ length: 10 }, (_, n) => `b line ${n + 1}`);
    for (const first of ["laptop", "desk"]) {
      const { a, b } = await pair({ "a.txt": text(TEN), "b.txt": text(B) });
      rmSync(join(a, "a.txt"));
      put(a, "c.txt", changed(0, "laptop's line"));
      put(
        a,
        "b.txt",
        text(B.map((line, n) => (n === 9 ? "laptop's b" : line))),
      );
      rmSync(join(b, "b.txt"));
      put(b, "c.txt", text(B));
      put(b, "a.txt", changed(0, "desk's line"));
      const [one, two] = first === "laptop" ? [a, b] : [b, a];
      await synced(one);
      await synced(two);
      await synced(one);
      const kept = {
        "c.txt": changed(0, "laptop's line"),
        "c (from desk).txt": text(
          B.map((line, n) => (n === 9 ? "laptop's b" : line)),
        ),
        "a.txt": changed(0, "desk's line"),
      };
      expect(notes(a), first).toEqual(kept);
      expect(notes(b), first).toEqual(kept);
    }
  });

  test("a note moved onto a name the other side also made, the same line changed: nothing lost, either side first", async () => {
    for (const first of ["laptop", "desk"]) {
      const { a, b } = await pair();
      rmSync(join(a, "n.txt"));
      put(a, "m.txt", changed(4, "laptop's line"));
      put(b, "n.txt", changed(4, "desk's line"));
      put(b, "m.txt", "desk's new note\n");
      const [one, two] = first === "laptop" ? [a, b] : [b, a];
      await synced(one);
      await synced(two);
      await synced(one);
      const kept = {
        "m.txt": changed(4, "laptop's line"),
        "m (from desk).txt": "desk's new note\n",
        "n.txt": changed(4, "desk's line"),
      };
      expect(notes(a), first).toEqual(kept);
      expect(notes(b), first).toEqual(kept);
    }
  });

  test("a note moved onto a name the other side also made, different lines changed: the edits are joined", async () => {
    const { a, b } = await pair();
    rmSync(join(a, "n.txt"));
    put(a, "m.txt", changed(0, "laptop's line"));
    put(b, "n.txt", changed(9, "desk's line"));
    put(b, "m.txt", "desk's new note\n");
    await synced(b);
    await synced(a);
    expect(notes(a)).toEqual({
      "m.txt": text(
        TEN.map((line, n) =>
          n === 0 ? "laptop's line" : n === 9 ? "desk's line" : line,
        ),
      ),
      "m (from desk).txt": "desk's new note\n",
    });
  });

  test("the host cannot be reached: offline, and the commit waits for the next run", async () => {
    const { hostPath, a } = await pair();
    git(a, "config", "remote.origin.url", "http://127.0.0.1:1/notes.git");
    put(a, "n.txt", changed(0, "offline"));
    expect(await sync(a)).toMatchObject({ state: "offline" });
    expect(git(a, "status", "--porcelain")).toBe("");
    git(a, "config", "remote.origin.url", hostPath);
    await synced(a);
    expect(hostNotes(hostPath)["n.txt"]).toBe(changed(0, "offline"));
  });

  test("a file that is not a note, on either side: never staged, changed or removed", async () => {
    const { hostPath, a, b } = await pair();
    const others = {
      "plan.md": "not a note\n",
      ".hidden/x.txt": "in a dot folder\n",
      "archive/archive/y.txt": "inside archive's own archive\n",
      "big.txt": "x".repeat(1024 * 1024 + 1),
    };
    for (const [name, text] of Object.entries(others)) put(a, name, text);
    put(a, "n.txt", changed(0, "a"));
    const before = snapshot(a);
    await synced(a);
    expect(snapshot(a)).toEqual(before);
    expect(Object.keys(hostNotes(hostPath))).toEqual(["n.txt"]);
    expect(git(a, "ls-files")).toBe("n.txt");
    // On the other side: files put on the host by hand are neither written here nor removed there.
    const clone = join(root, `clone-${Date.now()}`);
    git(root, "clone", "-q", hostPath, clone);
    writeFileSync(join(clone, "tool.sh"), "echo hi\n");
    git(clone, "add", "tool.sh");
    git(
      clone,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "-m",
      "by hand",
    );
    git(clone, "push", "-q", "origin", "main");
    put(b, "n.txt", changed(8, "b"));
    await synced(b);
    expect(existsSync(join(b, "tool.sh"))).toBe(false);
    expect(git(hostPath, "ls-tree", "--name-only", "main")).toContain(
      "tool.sh",
    );
  });

  test("line endings, hooks and signing are off for every call", async () => {
    const { hostPath, a } = await pair();
    git(a, "config", "core.autocrlf", "true");
    git(a, "config", "commit.gpgSign", "true");
    git(a, "config", "gpg.program", "no-such-program");
    put(a, ".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
    put(a, "n.txt", "windows\r\nline endings\r\n");
    await synced(a);
    expect(hostNotes(hostPath)["n.txt"]).toBe("windows\r\nline endings\r\n");
  });
});

// A commit made on the host by another program, as Notoak on another system would make it.
function byHand(
  hostPath: string,
  change: (clone: string) => void,
  message: string,
) {
  const clone = join(root, `clone-${Date.now()}`);
  git(root, "clone", "-q", hostPath, clone);
  change(clone);
  git(
    clone,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "commit",
    "-q",
    "-m",
    message,
  );
  git(clone, "push", "-q", "origin", "main");
}

describe("rare cases", () => {
  test.each([
    ["the note here, the folder there", "note", "folder"],
    ["the folder here, the note there", "folder", "note"],
  ])(
    "a note on one computer and a folder of the same name on the other: paused, nothing moved or uploaded (%s)",
    async (_, here, there) => {
      const { hostPath, a, b } = await pair();
      const make = { note: "t.txt", folder: "t.txt/inner.txt" };
      put(a, make[here as "note"], "laptop's\n");
      put(b, make[there as "note"], "desk's\n");
      await synced(b);
      const before = snapshot(a);
      const result = await sync(a);
      expect(result).toMatchObject({ state: "paused", reason: "other" });
      expect(result.message).toContain("t.txt");
      expect(snapshot(a)).toEqual(before);
      expect(Object.keys(hostNotes(hostPath)).sort()).toEqual(
        ["n.txt", make[there as "note"]].sort(),
      );
    },
  );

  test("a note moved here and its same line changed there under the old name: the second version is named after the other computer", async () => {
    const { a, b } = await pair();
    mkdirSync(join(a, "work"));
    renameSync(join(a, "n.txt"), join(a, "work/n.txt"));
    put(a, "work/n.txt", changed(4, "laptop's line"));
    put(b, "n.txt", changed(4, "desk's line"));
    await synced(b);
    const result = await synced(a);
    expect(result.twoVersions).toEqual([
      { note: "work/n.txt", copy: "work/n (from desk).txt" },
    ]);
  });

  test("a rename that changes only capital letters, made where case counts: applied here", async () => {
    const { hostPath, a } = await pair();
    byHand(
      hostPath,
      (clone) => {
        const blob = git(clone, "rev-parse", ":n.txt");
        git(clone, "rm", "-q", "--cached", "n.txt");
        git(
          clone,
          "update-index",
          "--add",
          "--cacheinfo",
          `100644,${blob},N.txt`,
        );
      },
      "Sync from linux",
    );
    await synced(a);
    expect(snapshot(a)).toEqual({
      "N.txt": Buffer.from(text(TEN)).toString("base64"),
    });
    expect(git(a, "ls-files")).toBe("N.txt");
    // The next run finds nothing to change.
    const head = git(a, "rev-parse", "HEAD");
    await synced(a);
    expect(git(a, "rev-parse", "HEAD")).toBe(head);
  });

  test("a folder there whose name is a file here that is not a note: paused, the file kept", async () => {
    const { a, b } = await pair();
    put(a, "work", "not a note\n");
    put(b, "work/new.txt", "new\n");
    await synced(b);
    const before = snapshot(a);
    const result = await sync(a);
    expect(result).toMatchObject({ state: "paused", reason: "other" });
    expect(result.message).toContain("work");
    expect(snapshot(a)).toEqual(before);
  });

  test("a note removed there and a folder of its name made: applied here", async () => {
    const { a, b } = await pair({ "x.txt": "old\n", "n.txt": text(TEN) });
    rmSync(join(b, "x.txt"));
    put(b, "x.txt/inner.txt", "inside\n");
    await synced(b);
    await synced(a);
    expect(notes(a)).toEqual({
      "n.txt": text(TEN),
      "x.txt/inner.txt": "inside\n",
    });
  });

  test("a .gitattributes in the repository changes no note's bytes", async () => {
    const hostPath = host();
    const seed = await computer(hostPath, "seed", { "n.txt": "one\ntwo\n" });
    byHand(
      hostPath,
      (clone) => {
        writeFileSync(join(clone, ".gitattributes"), "* text eol=crlf ident\n");
        git(clone, "add", ".gitattributes");
      },
      "attributes",
    );
    await synced(seed);
    const a = await computer(hostPath, "laptop");
    const b = await computer(hostPath, "desk");
    put(b, "n.txt", "one\ntwo $Id$\n");
    put(b, "m.txt", "crlf\r\nhere\r\n");
    await synced(b);
    await synced(a);
    const onHost = hostNotes(hostPath);
    expect(onHost["n.txt"]).toBe("one\ntwo $Id$\n");
    expect(onHost["m.txt"]).toBe("crlf\r\nhere\r\n");
    for (const path of [a, b, seed]) {
      await synced(path);
      expect(notes(path)).toEqual({
        "n.txt": onHost["n.txt"],
        "m.txt": onHost["m.txt"],
      });
    }
  });
});

// The second version is written and the branch moved before the upload.
test("a run whose upload is refused after a second version was written still lists it", async () => {
  const { hostPath, a, b } = await pair();
  put(a, "n.txt", changed(4, "laptop's line"));
  put(b, "n.txt", changed(4, "desk's line"));
  await synced(b);
  put(hostPath, "hooks/pre-receive", "#!/bin/sh\nexit 1\n");
  chmodSync(join(hostPath, "hooks/pre-receive"), 0o755);
  const result = await sync(a);
  expect(result).toMatchObject({
    state: "paused",
    twoVersions: [{ note: "n.txt", copy: "n (from desk).txt" }],
  });
  expect(read(a, "n (from desk).txt")).toBe(changed(4, "desk's line"));
});

describe("pauses leave the folder byte for byte as it was", () => {
  async function paused(path: string, reason: string, options: Options = {}) {
    const before = snapshot(path);
    const result = await sync(path, options);
    expect(result).toMatchObject({ state: "paused", reason, twoVersions: [] });
    expect(snapshot(path)).toEqual(before);
    return result;
  }

  test("no git", async () => {
    const { a } = await pair();
    const path = process.env.PATH;
    process.env.PATH = "";
    try {
      await paused(a, "no-git");
    } finally {
      process.env.PATH = path;
    }
  });

  test("sign-in needed, and no password in the message", async () => {
    const server = createServer((_, response) => {
      response.writeHead(401, { "WWW-Authenticate": 'Basic realm="notes"' });
      response.end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const { a } = await pair();
      const { port } = server.address() as AddressInfo;
      git(
        a,
        "config",
        "remote.origin.url",
        `http://127.0.0.1:${port}/notes.git`,
      );
      put(a, "n.txt", changed(0, "a"));
      await paused(a, "sign-in");
      git(
        a,
        "config",
        "remote.origin.url",
        `http://me:secret-token@127.0.0.1:${port}/notes.git`,
      );
      const { message } = await paused(a, "sign-in");
      expect(message).not.toContain("secret-token");
    } finally {
      server.close();
    }
  });

  test("repository is public", async () => {
    const { hostPath, a } = await pair();
    const before = git(hostPath, "rev-parse", "main");
    put(a, "n.txt", changed(0, "a"));
    await paused(a, "public", { visibility: "public" });
    expect(git(hostPath, "rev-parse", "main")).toBe(before);
  });

  test("many notes removed: more than 20, until run again with apply", async () => {
    const start = Object.fromEntries(
      Array.from({ length: 60 }, (_, n) => [`${n}.txt`, `${n}\n`]),
    );
    const { a, b } = await pair(start);
    for (let n = 0; n < 21; n += 1) rmSync(join(b, `${n}.txt`));
    await synced(b);
    await paused(a, "many-removed");
    await synced(a, { apply: true });
    expect(Object.keys(notes(a))).toHaveLength(39);
  });

  test("many notes removed: more than half", async () => {
    const { a, b } = await pair({
      "1.txt": "1\n",
      "2.txt": "2\n",
      "3.txt": "3\n",
    });
    rmSync(join(b, "1.txt"));
    rmSync(join(b, "2.txt"));
    await synced(b);
    await paused(a, "many-removed");
  });

  test("many notes removed: still paused after Keep when the other side then adds a note", async () => {
    const start = Object.fromEntries(
      Array.from({ length: 60 }, (_, n) => [`${n}.txt`, `${n}\n`]),
    );
    const { a, b } = await pair(start);
    for (let n = 0; n < 21; n += 1) rmSync(join(b, `${n}.txt`));
    await synced(b);
    await paused(a, "many-removed");
    put(b, "new.txt", "new\n");
    await synced(b);
    await paused(a, "many-removed");
    expect(Object.keys(notes(a))).toHaveLength(60);
  });

  test("many notes removed while others are added: paused", async () => {
    const start = Object.fromEntries(
      Array.from({ length: 60 }, (_, n) => [`${n}.txt`, `${n}\n`]),
    );
    const { a, b } = await pair(start);
    for (let n = 0; n < 25; n += 1) rmSync(join(b, `${n}.txt`));
    for (let n = 0; n < 5; n += 1) put(b, `new ${n}.txt`, `new ${n}\n`);
    await synced(b);
    await paused(a, "many-removed");
  });

  test("one note renamed and rewritten, on a computer that holds only that note: not a removal", async () => {
    const { a, b } = await pair({ "2026-12-15.txt": "Shopping\n" });
    rmSync(join(b, "2026-12-15.txt"));
    put(b, "Shopping.txt", "Shopping\n\nmilk\neggs\n");
    await synced(b);
    await synced(a);
    expect(notes(a)).toEqual({ "Shopping.txt": "Shopping\n\nmilk\neggs\n" });
  });

  test("not Notoak's state: another branch, a detached head, a merge in progress", async () => {
    const { a } = await pair();
    git(a, "checkout", "-q", "-b", "other");
    await paused(a, "not-notoak");
    git(a, "checkout", "-q", "--detach", "main");
    await paused(a, "not-notoak");
    git(a, "checkout", "-q", "main");
    const commit = [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "-m",
      "x",
    ];
    git(a, "checkout", "-q", "-b", "side");
    put(a, "x.md", "side\n");
    git(a, "add", "x.md");
    git(a, ...commit);
    git(a, "checkout", "-q", "main");
    put(a, "x.md", "main\n");
    git(a, "add", "x.md");
    git(a, ...commit);
    expect(spawnSync("git", ["merge", "side"], { cwd: a }).status).toBe(1);
    await paused(a, "not-notoak");
  });

  test("history rewritten", async () => {
    const { hostPath, a, b } = await pair();
    put(b, "n.txt", changed(0, "b"));
    await synced(b);
    await synced(a);
    git(hostPath, "update-ref", "refs/heads/main", "main~1");
    put(a, "n.txt", changed(1, "a"));
    await paused(a, "rewritten");
  });

  test("repository missing", async () => {
    const { a } = await pair();
    git(a, "config", "remote.origin.url", join(root, "gone.git"));
    await paused(a, "missing");
  });

  test("other: any git error not listed, with git's own message", async () => {
    const { a } = await pair();
    put(a, ".git/index.lock", "");
    put(a, "n.txt", changed(0, "a"));
    const { message } = await paused(a, "other");
    expect(message).toContain("index.lock");
    rmSync(join(a, ".git/index.lock"));
  });

  test("other: a note whose name differs only in case pauses instead of retrying for ever", async () => {
    const { a, b } = await pair();
    put(b, "Note.txt", "desk's\n");
    await synced(b);
    put(a, "note.txt", "laptop's\n");
    if (process.platform === "linux") {
      await synced(a);
      expect(notes(a)).toMatchObject({
        "Note.txt": "desk's\n",
        "note.txt": "laptop's\n",
      });
    } else {
      // To git these are two notes; this disk can hold only one of them.
      const { message } = await paused(a, "other");
      expect(message).toContain("Note.txt");
    }
  });
});

describe("a run stopped between its steps loses nothing", () => {
  async function scenario(stopAfter?: Options["stopAfter"]) {
    const start = {
      "n1.txt": text(TEN),
      "n2.txt": text(TEN),
      "n3.txt": text(TEN),
    };
    const { hostPath, a, b } = await pair(start);
    put(b, "n1.txt", changed(0, "b"));
    put(b, "n3.txt", changed(5, "desk's line"));
    await synced(b);
    put(a, "n2.txt", changed(0, "a"));
    put(a, "n3.txt", changed(5, "laptop's line"));
    if (stopAfter)
      expect(await sync(a, { stopAfter })).toMatchObject({ state: "stopped" });
    await synced(a);
    await synced(b);
    return { a: notes(a), b: notes(b), host: hostNotes(hostPath) };
  }

  test.each(["commit", "fetch", "write", "merge"] as const)(
    "stopped after %s, then a normal run: the same state as an unbroken run",
    async (step) => {
      const unbroken = await scenario();
      expect(Object.keys(unbroken.a)).toContain("n3 (from desk).txt");
      expect(await scenario(step)).toEqual(unbroken);
    },
  );
});

describe("one run at a time", () => {
  test("two runs on one folder at once: one waits as busy", async () => {
    const { a } = await pair();
    put(a, "n.txt", changed(0, "a"));
    const states = (await Promise.all([sync(a), sync(a)])).map(
      ({ state }) => state,
    );
    expect(states.sort()).toEqual(["busy", "synced"]);
  });

  test("a lock whose owner is gone is taken over after two minutes, not before", async () => {
    const { a } = await pair();
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    const lock = join(a, ".git", "notoak.lock");
    writeFileSync(lock, String(gone));
    expect(await sync(a)).toMatchObject({ state: "busy" });
    const old = new Date(Date.now() - 3 * 60_000);
    utimesSync(lock, old, old);
    await synced(a);
    expect(existsSync(lock)).toBe(false);
  });
});

describe("setup", () => {
  test("init makes a repository, keeps one that is already there, refuses one inside another", async () => {
    const path = folder("new");
    expect(await init(path)).toBeUndefined();
    expect(existsSync(join(path, ".git"))).toBe(true);
    expect(await init(path)).toBeUndefined();
    const inside = join(path, "notes");
    mkdirSync(inside);
    expect(await init(inside)).toMatchObject({ reason: "not-notoak" });
    expect(existsSync(join(inside, ".git"))).toBe(false);
  });

  test("init refuses a repository with commits that Notoak did not set up", async () => {
    const path = folder("own");
    git(path, "init", "-q");
    put(path, "n.txt", "mine\n");
    git(path, "add", "n.txt");
    git(
      path,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-qm",
      "x",
    );
    expect(await init(path)).toMatchObject({ reason: "not-notoak" });
  });

  test("attach sets an accepted address and refuses others before git is started", async () => {
    const path = folder("attach");
    await init(path);
    expect(await attach(path, "git@example.com:me/notes.git")).toBeUndefined();
    expect(git(path, "config", "remote.origin.url")).toBe(
      "git@example.com:me/notes.git",
    );
    // In a folder that does not exist, starting git would fail differently.
    const nowhere = join(root, "nowhere");
    for (const address of [
      "-oProxyCommand=x",
      "ext::sh -c x",
      "https://me:token@example.com/x",
    ]) {
      expect(await attach(nowhere, address)).toMatchObject({ reason: "other" });
    }
    const token = "https://made-up-token@example.com/x";
    expect((await attach(nowhere, token))?.message).toMatch(/^Remove the name/);
    expect(git(path, "config", "remote.origin.url")).toBe(
      "git@example.com:me/notes.git",
    );
  });

  test("the first run against an empty repository pushes this folder's notes", async () => {
    const hostPath = host();
    await computer(hostPath, "laptop", {
      "n.txt": "one\n",
      "work/m.txt": "two\n",
    });
    expect(hostNotes(hostPath)).toEqual({
      "n.txt": "one\n",
      "work/m.txt": "two\n",
    });
  });

  test("the first run against a repository that holds notes keeps both sets", async () => {
    const { hostPath, a } = await pair({
      "n.txt": "laptop's\n",
      "only-laptop.txt": "l\n",
    });
    const c = await computer(hostPath, "tablet", {
      "n.txt": "tablet's\n",
      "only-tablet.txt": "t\n",
    });
    const all = {
      "n.txt": "tablet's\n",
      "n (from laptop).txt": "laptop's\n",
      "only-laptop.txt": "l\n",
      "only-tablet.txt": "t\n",
    };
    expect(notes(c)).toEqual(all);
    await synced(a);
    expect(notes(a)).toEqual(all);
  });

  test("the first run takes the repository's own branch", async () => {
    // An empty repository has no branch to take (it gets main), so this one has a commit on master.
    const hostPath = host();
    git(hostPath, "symbolic-ref", "HEAD", "refs/heads/master");
    const seed = folder("seed");
    git(seed, "init", "-q", "--initial-branch=master");
    put(seed, "README.md", "notes\n");
    git(seed, "add", "README.md");
    git(
      seed,
      "-c",
      "user.name=s",
      "-c",
      "user.email=s@x",
      "commit",
      "-qm",
      "s",
    );
    git(seed, "push", "-q", hostPath, "master");
    await computer(hostPath, "laptop", { "n.txt": "one\n" });
    expect(hostNotes(hostPath, "master")).toEqual({
      "README.md": "notes\n",
      "n.txt": "one\n",
    });
  });

  test("the first run refuses a repository that holds files that are not notes", async () => {
    const { hostPath, a } = await pair();
    put(a, "src/app.js", "code\n");
    git(a, "add", "src/app.js");
    git(
      a,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "-m",
      "code",
    );
    git(a, "push", "-q", "origin", "main");
    const path = folder("tablet");
    put(path, "n.txt", "mine\n");
    await init(path);
    git(path, "config", "remote.origin.url", hostPath);
    const before = snapshot(path);
    expect(await firstRun(path, { device: "tablet" })).toMatchObject({
      reason: "not-notoak",
    });
    expect(snapshot(path)).toEqual(before);
  });
});
