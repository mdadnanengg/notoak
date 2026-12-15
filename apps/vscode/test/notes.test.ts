import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { missing } from "../src/format";
import {
  archiveNote,
  folderFor,
  folderNameProblem,
  kindAt,
  listArchived,
  listNotes,
  makeFolder,
  moveNote,
  nameAfterTitle,
  newNotePath,
  recentNotes,
  removeEmptyNotes,
  removeFolder,
  renameFolder,
  restoreNote,
  searchNotes,
  writeNewNote,
} from "../src/notes";

// Lets a test make every rename fail, act as a disk that has no links, or remove a file just before
// Notoak does, as another window would.
const fail = vi.hoisted(() => ({ rename: false, link: false, gone: false }));
vi.mock("node:fs/promises", async (actual) => {
  const fs = await actual<typeof import("node:fs/promises")>();
  const refused = () =>
    Promise.reject(Object.assign(new Error("refused"), { code: "EPERM" }));
  const rename: typeof fs.rename = (from, to) =>
    fail.rename ? refused() : fs.rename(from, to);
  const link: typeof fs.link = (from, to) =>
    fail.rename || fail.link ? refused() : fs.link(from, to);
  const unlink: typeof fs.unlink = async (path) => {
    await fs.unlink(path);
    if (fail.gone) throw Object.assign(new Error("gone"), { code: "ENOENT" });
  };
  return { ...fs, rename, link, unlink };
});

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

afterEach(() => {
  fail.rename = false;
  fail.link = false;
  fail.gone = false;
  rmSync(folder, { recursive: true });
});

// The texts of the files in a folder, not in its folders, sorted.
async function textsIn(path: string): Promise<string[]> {
  const files = (await readdir(path, { withFileTypes: true })).filter((entry) =>
    entry.isFile(),
  );
  const texts = await Promise.all(
    files.map(({ name }) => readFile(join(path, name), "utf8")),
  );
  return texts.sort();
}

async function put(name: string, text: string | Buffer, secondsAgo = 0) {
  const path = join(folder, name);
  await mkdir(dirname(path), { recursive: true });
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

test("cleanup removes only old, zero-length .txt files in note folders and archive", async () => {
  await mkdir(join(folder, "20260101-090000-009.txt"));
  await put(NAME, "", 61);
  await put(NEXT, "", 30);
  await put("todo.txt", "", 3600);
  await put("todo.md", "", 3600);
  await put("20260101-090000-002.txt", "a", 3600);
  await put("20260101-090000-003.txt", "\n", 3600);
  await put("20260101-090000-004.txt", "\ufeff", 3600);
  await put(join("work", "deep", "empty.txt"), "", 3600);
  await put(join(".git", "empty.txt"), "", 3600);
  await put(join("archive", NAME), "", 3600);
  await put(join("archive", "work", "empty.txt"), "", 3600);
  await removeEmptyNotes(folder);
  expect((await readdir(folder)).sort()).toEqual([
    ".git",
    NEXT,
    "20260101-090000-002.txt",
    "20260101-090000-003.txt",
    "20260101-090000-004.txt",
    "20260101-090000-009.txt",
    "archive",
    "todo.md",
    "work",
  ]);
  expect(await readdir(join(folder, "work", "deep"))).toEqual([]);
  expect(await readdir(join(folder, ".git"))).toEqual(["empty.txt"]);
  expect(await readdir(join(archive, "work"))).toEqual([]);
  expect(await readdir(archive)).toEqual(["work"]);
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

  const { notes } = await listNotes(folder);
  expect(notes).toEqual([
    {
      id: "new.txt",
      path: join(folder, "new.txt"),
      folder: "",
      shownTitle: "Only text",
      title: "",
      text: "Only text",
    },
    {
      id: "old.txt",
      path: join(folder, "old.txt"),
      folder: "",
      shownTitle: "Old",
      title: "Old",
      text: "étage",
    },
  ]);
  const archived = await listArchived(folder);
  expect(archived.map(({ shownTitle }) => shownTitle)).toEqual(["Gone"]);
  const found = searchNotes(notes, "E\u0301TAGE");
  expect(found.map(({ note }) => note.id)).toEqual(["old.txt"]);
});

test("a folder that does not exist has no notes", async () => {
  const none = join(folder, "none");
  expect(await listNotes(none)).toEqual({ notes: [], folders: [] });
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

  test("reaches only notes, in every note folder", () => {
    expect(kindAt(folder, join(folder, NAME))).toBe("note");
    expect(kindAt(folder, join(folder, "a", "b", NAME))).toBe("note");
    expect(kindAt(folder, join(folder, "a", "b", "x.md"))).toBe(undefined);
    expect(kindAt(folder, join(folder, "archive", "a", NAME))).toBe("archived");
    expect(kindAt(folder, join(folder, ".git", NAME))).toBe(undefined);
    expect(kindAt(folder, join(folder, "..", NAME))).toBe(undefined);
    expect(kindAt(folder, folder)).toBe(undefined);
    expect(kindAt(folder, join(tmpdir(), NAME))).toBe(undefined);
  });
});

describe("folders", () => {
  test("are listed at any depth, but not dot folders or archive", async () => {
    await put("top.txt", "Top", 30);
    await put(join("work", "a.txt"), "A", 20);
    await put(join("work", "meetings", "b.txt"), "B", 10);
    await mkdir(join(folder, "empty"));
    await put(join(".git", "c.txt"), "C");
    await put(join(".hidden", "inner", "d.txt"), "D");
    await put(join("archive", "work", "e.txt"), "E");

    const { notes, folders } = await listNotes(folder);
    expect(folders.sort()).toEqual(["empty", "work", "work/meetings"]);
    expect(notes.map(({ id, folder }) => [id, folder])).toEqual([
      ["work/meetings/b.txt", "work/meetings"],
      ["work/a.txt", "work"],
      ["top.txt", ""],
    ]);
    expect(notes[0]?.path).toBe(join(folder, "work", "meetings", "b.txt"));
    const archived = await listArchived(folder);
    expect(archived.map(({ id, folder }) => [id, folder])).toEqual([
      ["work/e.txt", "work"],
    ]);
  });

  test("names follow the contract's rule and are not taken twice", async () => {
    await mkdir(join(folder, "Work"));
    const problem = (at: string, name: string, own?: string) =>
      folderNameProblem(folder, at, name, own);
    expect(await problem("", "ideas")).toBe(undefined);
    expect(await problem("", "work")).toBe("taken");
    expect(await problem("", "work", "Work")).toBe(undefined);
    expect(await problem("Work", "archive")).toBe(undefined);
    for (const name of [
      "",
      "archive",
      "Archive",
      ".git",
      "a/b",
      "a\\b",
      "CON",
      "x.",
      " x",
      "a  b",
      "20260101-090000-000",
    ]) {
      expect(await problem("", name)).toBe("not allowed");
    }
  });

  test("are made, renamed and removed only when empty", async () => {
    await makeFolder(folder, "", "work");
    await makeFolder(folder, "work", "meetings");
    await expect(makeFolder(folder, "", "work")).rejects.toThrow();
    await put(join("work", "meetings", "a.txt"), "A");

    await renameFolder(folder, "work/meetings", "calls");
    expect(await readdir(join(folder, "work"))).toEqual(["calls"]);
    expect(await readFile(join(folder, "work", "calls", "a.txt"), "utf8")).toBe(
      "A",
    );

    await expect(removeFolder(folder, "work")).rejects.toThrow();
    await expect(removeFolder(folder, "work/calls")).rejects.toThrow();
    expect(await readFile(join(folder, "work", "calls", "a.txt"), "utf8")).toBe(
      "A",
    );
    await put(join("work", "empty", ".keep"), "");
    await expect(removeFolder(folder, "work/empty")).rejects.toThrow();

    await mkdir(join(folder, "work", "gone"));
    await removeFolder(folder, "work/gone");
    expect((await readdir(join(folder, "work"))).sort()).toEqual([
      "calls",
      "empty",
    ]);
  });

  test("a note moves to another folder and to the top", async () => {
    await put("a.txt", "A");
    expect(await moveNote(folder, "a.txt", "work/deep")).toBe(true);
    expect(await readdir(folder)).toEqual(["work"]);
    expect(await readFile(join(folder, "work", "deep", "a.txt"), "utf8")).toBe(
      "A",
    );

    expect(await moveNote(folder, "work/deep/a.txt", "")).toBe(true);
    expect(await readdir(join(folder, "work", "deep"))).toEqual([]);
    expect(await readFile(join(folder, "a.txt"), "utf8")).toBe("A");
  });

  test("a move onto the note's own folder changes nothing", async () => {
    await put(join("work", "a.txt"), "A");
    expect(await moveNote(folder, "work/a.txt", "work")).toBe(false);
    expect(await readdir(join(folder, "work"))).toEqual(["a.txt"]);
  });

  test("a move onto a taken name keeps both files", async () => {
    await put("Plan.txt", "moved");
    await put(join("work", "plan.txt"), "first");
    await put(join("work", "Plan 2.txt"), "second");
    await put(NAME, "moved date");
    await put(join("work", NAME), "first date");
    await moveNote(folder, "Plan.txt", "work");
    await moveNote(folder, NAME, "work");
    expect(await readdir(folder)).toEqual(["work"]);
    const texts = async (...names: string[]) =>
      Promise.all(
        names.map((name) => readFile(join(folder, "work", name), "utf8")),
      );
    expect(await texts("plan.txt", "Plan 2.txt", "Plan 3.txt")).toEqual([
      "first",
      "second",
      "moved",
    ]);
    expect(await texts(NAME, NEXT)).toEqual(["first date", "moved date"]);
  });

  test("notes of one name moved and archived together keep every file", async () => {
    await put(join("a", "Plan.txt"), "from a");
    await put(join("b", "Plan.txt"), "from b");
    await put(join("c", "Plan.txt"), "from c");
    await put(join("archive", "c", "Plan.txt"), "archived");
    await Promise.all([
      moveNote(folder, "a/Plan.txt", ""),
      moveNote(folder, "b/Plan.txt", ""),
      archiveNote(folder, "c/Plan.txt"),
    ]);
    expect(await textsIn(folder)).toEqual(["from a", "from b"]);
    expect(await textsIn(join(archive, "c"))).toEqual(["archived", "from c"]);
  });

  test("archive keeps the folder path and restore makes the folder again", async () => {
    await put(join("work", "deep", "a.txt"), "A");
    await archiveNote(folder, "work/deep/a.txt");
    expect(await readFile(join(archive, "work", "deep", "a.txt"), "utf8")).toBe(
      "A",
    );
    await removeFolder(folder, "work/deep");
    await removeFolder(folder, "work");
    expect(await readdir(folder)).toEqual(["archive"]);

    const [archived] = await listArchived(folder);
    await restoreNote(folder, archived!.id);
    expect(await readFile(join(folder, "work", "deep", "a.txt"), "utf8")).toBe(
      "A",
    );
    expect(await readdir(join(archive, "work", "deep"))).toEqual([]);
  });

  test("a new note is begun in the folder asked for", async () => {
    const path = await newNotePath(folder, "work/deep");
    expect(dirname(path)).toBe(join(folder, "work", "deep"));
    expect(kindAt(folder, path)).toBe("note");
  });
});

describe("search", () => {
  test("lists title starts, then title matches, then text matches, newest first in each", async () => {
    await put(
      join("work", "deep", "meeting.txt"),
      "Meeting\n\nask who runs the standup",
      1,
    );
    await put("old.txt", "Old standup", 2);
    await put("older.txt", "Standup points", 3);
    await put("oldest.txt", "standup again", 4);
    await put("other.txt", "Other\n\nnothing here", 5);

    const { notes } = await listNotes(folder);
    const found = searchNotes(notes, "STAND");
    expect(found.map(({ note, line }) => [note.id, note.folder, line])).toEqual(
      [
        ["older.txt", "", undefined],
        ["oldest.txt", "", undefined],
        ["old.txt", "", undefined],
        ["work/deep/meeting.txt", "work/deep", "ask who runs the standup"],
      ],
    );
    const all = searchNotes(notes, "").map(({ note }) => note.id);
    expect(all).toEqual(notes.map(({ id }) => id));
  });

  test("shows the first matching line, trimmed and cut to 100 characters", async () => {
    const long = `  ${"x".repeat(98)}😀😀 find`;
    await put("a.txt", `A\n\nfirst\n${long}\nfind again`);
    const { notes } = await listNotes(folder);
    const [found] = searchNotes(notes, "find");
    expect(found?.line).toBe(`${"x".repeat(98)}😀😀`);
  });
});

test("recent lists the ten newest notes of all folders", async () => {
  for (let n = 1; n <= 12; n += 1) {
    await put(join(n % 2 ? "work" : "", `${n}.txt`), `Note ${n}`, n);
  }
  const { notes } = await listNotes(folder);
  expect(recentNotes(notes).map(({ shownTitle }) => shownTitle)).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Note ${n}`),
  );
});

describe("a date-named note is named after its title", () => {
  test("once, keeping its content", async () => {
    await put(join("work", NAME), "Plan: today\n\ntext");
    const named = await nameAfterTitle(join(folder, "work", NAME));
    expect(named).toBe(join(folder, "work", "Plan today.txt"));
    expect(await readdir(join(folder, "work"))).toEqual(["Plan today.txt"]);
    expect(await readFile(named!, "utf8")).toBe("Plan: today\n\ntext");
    expect(await nameAfterTitle(named!)).toBeUndefined();
  });

  test("but a file with any other name keeps it", async () => {
    await put("plan.txt", "A new title");
    expect(await nameAfterTitle(join(folder, "plan.txt"))).toBeUndefined();
    expect(await readdir(folder)).toEqual(["plan.txt"]);
  });

  test("and two notes with one title end as two files", async () => {
    await put(NAME, "Plan\n\nfirst");
    await put(NEXT, "plan\n\nsecond");
    await nameAfterTitle(join(folder, NAME));
    await nameAfterTitle(join(folder, NEXT));
    expect(await readFile(join(folder, "Plan.txt"), "utf8")).toBe(
      "Plan\n\nfirst",
    );
    expect(await readFile(join(folder, "plan 2.txt"), "utf8")).toBe(
      "plan\n\nsecond",
    );
  });

  // Each closed tab is reported on its own, so the renames of two notes can run at the same time.
  test.each([2, 20])(
    "and %i notes with one title whose renames start together end as that many files",
    async (count) => {
      const names = Array.from(
        { length: count },
        (_, n) => `20260101-090000-${String(n).padStart(3, "0")}.txt`,
      );
      const texts = names.map((_, n) => `Todo\n\nnote ${n + 1}`);
      for (const [n, name] of names.entries()) await put(name, texts[n]!);
      await Promise.all(
        names.map((name) => nameAfterTitle(join(folder, name))),
      );
      expect(await textsIn(folder)).toEqual([...texts].sort());
      expect(
        (await readdir(folder)).filter((name) => /^Todo/.test(name)),
      ).toHaveLength(count);
    },
  );

  // Another window, or the same code loaded twice, does not share this window's order.
  test("and a rename never replaces a file another window just made", async () => {
    vi.resetModules();
    const other = await import("../src/notes");
    await put(NAME, "Todo\n\nhere");
    await put(NEXT, "Todo\n\nthere");
    await Promise.all([
      nameAfterTitle(join(folder, NAME)),
      other.nameAfterTitle(join(folder, NEXT)),
    ]);
    expect(await textsIn(folder)).toEqual(["Todo\n\nhere", "Todo\n\nthere"]);
  });

  test("and on a disk without links, renames started together still keep every file", async () => {
    fail.link = true;
    await put(NAME, "Todo\n\nfirst");
    await put(NEXT, "Todo\n\nsecond");
    await Promise.all([
      nameAfterTitle(join(folder, NAME)),
      nameAfterTitle(join(folder, NEXT)),
    ]);
    expect((await readdir(folder)).sort()).toEqual(["Todo 2.txt", "Todo.txt"]);
    expect(await textsIn(folder)).toEqual(["Todo\n\nfirst", "Todo\n\nsecond"]);
  });

  test("and a note whose old name another window removed meanwhile keeps its new name", async () => {
    await put(NAME, "Plan\n\ntext");
    fail.gone = true;
    expect(await nameAfterTitle(join(folder, NAME))).toBe(
      join(folder, "Plan.txt"),
    );
    expect(await readdir(folder)).toEqual(["Plan.txt"]);
    expect(await textsIn(folder)).toEqual(["Plan\n\ntext"]);
  });

  test("except when it is not saved, empty or keeps its date name by the rule", async () => {
    await put(NAME, "");
    await put(NEXT, "CON");
    for (const name of [NAME, NEXT, "20260101-090000-002.txt"]) {
      expect(await nameAfterTitle(join(folder, name))).toBeUndefined();
    }
    expect((await readdir(folder)).sort()).toEqual([NAME, NEXT]);
  });

  test("and a rename that fails leaves the file as it was", async () => {
    await put(NAME, "Plan");
    fail.rename = true;
    expect(await nameAfterTitle(join(folder, NAME))).toBeUndefined();
    expect(await readdir(folder)).toEqual([NAME]);
    expect(await readFile(join(folder, NAME), "utf8")).toBe("Plan");
  });
});
