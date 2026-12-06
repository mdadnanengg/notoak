import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { missing } from "../src/format";
import {
  archiveNote,
  folderFor,
  isInFolder,
  listArchived,
  listNotes,
  newNotePath,
  removeEmptyNotes,
  restoreNote,
  searchNotes,
  writeNewNote,
} from "../src/notes";

const NAME = "20260101-090000-000.txt";
const NEXT = "20260101-090000-001.txt";
// A byte-order mark, Windows line endings, no final line ending, and a byte that is not UTF-8.
const BYTES = Buffer.from([0xef, 0xbb, 0xbf, 65, 13, 10, 13, 10, 98, 0xff]);

let folder = "";
let archive = "";

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "notoak-"));
  archive = join(folder, "archive");
});

afterEach(() => rmSync(folder, { recursive: true }));

async function put(name: string, text: string | Buffer, secondsAgo = 0) {
  const path = join(folder, name);
  await writeFile(path, text);
  const time = new Date(Date.now() - secondsAgo * 1000);
  await utimes(path, time, time);
}

test("two names asked for in the same millisecond differ", async () => {
  vi.useFakeTimers({ now: new Date(2026, 0, 1, 9), toFake: ["Date"] });
  try {
    await put(NAME, "here already");
    const paths = await Promise.all([newNotePath(folder), newNotePath(folder)]);
    expect(paths.sort()).toEqual([
      join(folder, NEXT),
      join(folder, "20260101-090000-002.txt"),
    ]);
  } finally {
    vi.useRealTimers();
  }
});

describe("archive and restore", () => {
  test("keep the file's bytes", async () => {
    await put(NAME, BYTES);
    await archiveNote(folder, NAME);
    expect(await readdir(folder)).toEqual(["archive"]);
    expect(await readFile(join(archive, NAME))).toEqual(BYTES);

    await restoreNote(folder, NAME);
    expect(await readdir(archive)).toEqual([]);
    expect(await readFile(join(folder, NAME))).toEqual(BYTES);
  });

  test("onto an existing name keep both files", async () => {
    await mkdir(archive);
    await put(NAME, "second");
    await put(join("archive", NAME), "first");
    await archiveNote(folder, NAME);
    expect(await readFile(join(archive, NAME), "utf8")).toBe("first");
    expect(await readFile(join(archive, NEXT), "utf8")).toBe("second");

    await put(NEXT, "third");
    await restoreNote(folder, NEXT);
    expect(await readFile(join(folder, NEXT), "utf8")).toBe("third");
    expect(
      await readFile(join(folder, "20260101-090000-002.txt"), "utf8"),
    ).toBe("second");
  });

  test("keep both files when the names differ only in letter case", async () => {
    await mkdir(archive);
    await put("todo.txt", "second");
    await put(join("archive", "TODO.txt"), "first");
    await archiveNote(folder, "todo.txt");
    const names = await readdir(archive);
    const texts = await Promise.all(
      names.map((name) => readFile(join(archive, name), "utf8")),
    );
    expect(texts.sort()).toEqual(["first", "second"]);
  });

  test("change nothing when they fail", async () => {
    await put("archive", "a file where the folder should be");
    await put(NAME, "a note");
    await expect(archiveNote(folder, NAME)).rejects.toThrow();
    expect(await readFile(join(folder, NAME), "utf8")).toBe("a note");
  });
});

test("cleanup removes only an old, zero-length, Notoak-named file", async () => {
  await mkdir(archive);
  await mkdir(join(folder, "20260101-090000-009.txt"));
  await put(NAME, "", 61);
  await put(NEXT, "", 30);
  await put("todo.txt", "", 3600);
  await put("20260101-090000-002.txt", "a", 3600);
  await put("20260101-090000-003.txt", "\n", 3600);
  await put("20260101-090000-004.txt", "\ufeff", 3600);
  await put(join("archive", NAME), "", 3600);
  await removeEmptyNotes(folder);
  expect((await readdir(folder)).sort()).toEqual([
    NEXT,
    "20260101-090000-002.txt",
    "20260101-090000-003.txt",
    "20260101-090000-004.txt",
    "20260101-090000-009.txt",
    "archive",
    "todo.txt",
  ]);
  expect(await readdir(archive)).toEqual([NAME]);
});

test("the lists follow the contract and leave out what is not a note", async () => {
  await mkdir(archive);
  await mkdir(join(folder, "folder.txt"));
  await put("old.txt", "Old\n\nétage", 20);
  await put("new.txt", "\n\nOnly text", 10);
  await put("blank.txt", " \n \n");
  await put("note.md", "Not a note");
  await put("large.txt", "a".repeat(1024 * 1024 + 1));
  await put(join("archive", "gone.txt"), "Gone");

  const notes = await listNotes(folder);
  expect(notes).toEqual([
    {
      id: "new.txt",
      path: join(folder, "new.txt"),
      shownTitle: "Only text",
      title: "",
      text: "Only text",
    },
    {
      id: "old.txt",
      path: join(folder, "old.txt"),
      shownTitle: "Old",
      title: "Old",
      text: "étage",
    },
  ]);
  const archived = await listArchived(folder);
  expect(archived.map(({ shownTitle }) => shownTitle)).toEqual(["Gone"]);
  const found = searchNotes(notes, "E\u0301TAGE");
  expect(found.map(({ id }) => id)).toEqual(["old.txt"]);
});

test("a folder that does not exist has no notes", async () => {
  const none = join(folder, "none");
  expect(await listNotes(none)).toEqual([]);
  expect(await listArchived(none)).toEqual([]);
  await removeEmptyNotes(none);
});

test("a setting that is not a full path is taken from the home folder", () => {
  expect(folderFor("")).toBe(join(homedir(), "Notoak"));
  expect(folderFor(" ")).toBe(join(homedir(), "Notoak"));
  expect(folderFor("~")).toBe(join(homedir(), "Notoak"));
  expect(folderFor("notes")).toBe(join(homedir(), "notes"));
  expect(folderFor("~/notes")).toBe(join(homedir(), "notes"));
  expect(folderFor("/data/notes")).toBe("/data/notes");
  expect(folderFor("D:\\notes")).toBe("D:\\notes");
});

test.each([
  ["A", 0, false, "A\n\n\n"],
  ["A\nb", 1, true, "A\n\nb\n"],
  ["A\n\nb", 2, false, "A\n\nb\n"],
  ["A\r\n\r\nb\r\n\r\n\r\n", 0, false, "A\n\nb\n"],
  ["A\n\nb\n\n\n", 4, false, "A\n\nb\n\n"],
  ["A\nb\n\n\n", 3, true, "A\n\nb\n\n"],
  ["\nb", 1, true, "\n\nb\n"],
])("what %j needs with the cursor on line %i", (typed, line, empty, whole) => {
  expect(missing(typed, line)).toEqual({
    needsEmptyLine: empty,
    lineCount: whole.split("\n").length,
  });
});

describe("a new note's tab", () => {
  test("makes no file for text that is not a note", async () => {
    for (const text of ["\n\n\n", "   \n\n\n", ""]) {
      await writeNewNote(join(folder, NAME), Buffer.from(text));
    }
    expect(await readdir(folder)).toEqual([]);
  });

  test("makes the file of a note in the folder it was begun in, made if needed", async () => {
    const inner = join(folder, "folder before the setting changed");
    await writeNewNote(join(inner, NAME), Buffer.from("A\n\n\n"));
    expect(await readFile(join(inner, NAME), "utf8")).toBe("A\n\n\n");
  });

  test("still writes a file that exists, also when emptied", async () => {
    await put(NAME, "A\n\n\n");
    await writeNewNote(join(folder, NAME), Buffer.from("\n\n\n"));
    expect(await readFile(join(folder, NAME), "utf8")).toBe("\n\n\n");
  });

  test("reaches only files directly inside the notes folder", () => {
    expect(isInFolder(folder, join(folder, NAME))).toBe(true);
    expect(isInFolder(folder, join(folder, "archive", NAME))).toBe(false);
    expect(isInFolder(folder, join(folder, "..", NAME))).toBe(false);
    expect(isInFolder(folder, folder)).toBe(false);
    expect(isInFolder(folder, join(tmpdir(), NAME))).toBe(false);
  });
});
