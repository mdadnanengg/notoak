import {
  mkdtempSync,
  cpSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import expected from "../packages/note-format/fixtures/expected.json";
import * as claudeCode from "../apps/claude-code/hooks/notes";
import * as vscode from "../apps/vscode/src/format";

const FIXTURES = join(
  import.meta.dirname,
  "../packages/note-format/fixtures/notes",
);
const folder = mkdtempSync(join(tmpdir(), "notoak-"));

beforeAll(() => {
  cpSync(FIXTURES, folder, { recursive: true });
  const samples = [
    ...expected.notes,
    expected.notANote,
    ...expected.archived.map((note) => ({
      ...note,
      folder: posix.join("archive", note.folder),
    })),
  ];
  for (const { file, folder: from, modified } of samples) {
    const time = new Date(modified);
    utimesSync(join(folder, from, file), time, time);
  }
});

afterAll(() => rmSync(folder, { recursive: true }));

// Every file under `at`, as a path relative to the notes folder with `/` between the parts.
function walk(at = ""): string[] {
  const entries = readdirSync(join(folder, at), { withFileTypes: true });
  return entries.flatMap((entry) => {
    const path = posix.join(at, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

type Format = Omit<typeof claudeCode, "sameNote">;

describe.each<[string, Format]>([
  ["Claude Code", claudeCode],
  ["VS Code", vscode],
])("%s", (_, format) => {
  function load(kind: "note" | "archived") {
    const notes = walk()
      .filter((path) => format.kindOf(path) === kind)
      .map((path) => {
        const parts = path.split("/");
        if (kind === "archived") parts.shift();
        return {
          path,
          name: parts.pop() ?? "",
          folder: parts.join("/"),
          stat: statSync(join(folder, path)),
        };
      })
      .filter(({ name, stat }) => format.isNoteFile(name, stat.size))
      .map(({ path, stat, ...place }) => ({
        ...format.parse(readFileSync(join(folder, path), "utf8")),
        ...place,
        modified: stat.mtimeMs,
      }));
    return format.sort(notes.filter(format.isNote));
  }

  function shown(notes: ReturnType<typeof load>) {
    return notes.map((note) => ({
      file: note.name,
      folder: note.folder,
      title: note.title,
      shownTitle: format.shownTitle(note),
      text: note.text,
    }));
  }

  function inOrder(samples: typeof expected.archived) {
    return [...samples]
      .sort((a, b) => a.position - b.position)
      .map(({ file, folder, title, shownTitle, text }) => {
        return { file, folder, title, shownTitle, text };
      });
  }

  test("every sample note, in every folder, has its title, text and position", () => {
    expect(shown(load("note"))).toEqual(inOrder(expected.notes));
  });

  test("the file of only spaces is not a note", () => {
    const names = load("note").map(({ name }) => name);
    expect(names).not.toContain(expected.notANote.file);
  });

  test("the archived samples are read the same way, with their folders", () => {
    expect(shown(load("archived"))).toEqual(inOrder(expected.archived));
  });

  test.each(expected.paths)("$path is $kind", ({ path, kind }) => {
    expect(format.kindOf(path) ?? null).toBe(kind);
  });

  test("every sample file says whether it is a note", () => {
    const listed = expected.paths.map(({ path }) => path);
    expect(listed).toEqual(expect.arrayContaining(walk()));
  });

  test.each(expected.searches)(
    'search for "$search"',
    ({ search, matches }) => {
      const found = format.search(load("note"), search);
      expect(found.map(({ name }) => name)).toEqual(matches);
    },
  );

  test("the write example", () => {
    const { title, text, bytes } = expected.write;
    expect([...Buffer.from(format.build({ title, text }))]).toEqual(bytes);
  });

  test("a note with an empty text", () => {
    const empty = { title: "A", text: "" };
    expect(format.build(empty)).toBe("A\n\n\n");
    expect(format.parse(format.build(empty))).toEqual(empty);
  });

  test("an existing file keeps Windows line endings if it contained any", () => {
    const note = { title: "A", text: "b\nc" };
    expect(format.build(note, "A\n\r\nb\n")).toBe("A\r\n\r\nb\r\nc\r\n");
    expect(format.build(note, "A\n\nb\n")).toBe("A\n\nb\nc\n");
  });

  test("a sample with Windows line endings is rebuilt byte for byte", () => {
    const before = readFileSync(
      join(folder, "20260103-090000-000.txt"),
      "utf8",
    );
    expect(format.build(format.parse(before), before)).toBe(before);
  });

  test("a byte-order mark is never written", () => {
    const before = readFileSync(
      join(folder, "20260104-090000-000.txt"),
      "utf8",
    );
    expect(before.charCodeAt(0)).toBe(0xfeff);
    expect(format.build(format.parse(before), before).charCodeAt(0)).not.toBe(
      0xfeff,
    );
  });

  test("a new name is the local time, moved on until it is free", () => {
    const time = new Date(2026, 10, 30, 10, 15, 2, 999).getTime();
    expect(format.newName(time, new Set())).toBe("20261130-101502-999.txt");
    expect(format.newName(time, new Set(["20261130-101502-999.txt"]))).toBe(
      "20261130-101503-000.txt",
    );
    expect(format.timeOf("20261130-101502-999.txt")).toBe(time);
    expect(format.timeOf("todo.txt")).toBeUndefined();
  });

  test("only .txt files up to 1 MB are notes", () => {
    expect(format.isNoteFile("a.txt", 1024 * 1024)).toBe(true);
    expect(format.isNoteFile("a.txt", 1024 * 1024 + 1)).toBe(false);
    expect(format.isNoteFile("a.md", 1)).toBe(false);
  });
});

describe("VS Code file names from titles", () => {
  test.each(expected.names)("$title gives $name", ({ title, inUse, name }) => {
    expect(vscode.nameFromTitle(title, new Set(inUse)) ?? null).toBe(name);
  });
});
