import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine, Mounted } from "claude-code/testing";

const FOLDER = "/home/me/Notoak";
const NOTE = "20260101-090000-000.txt";
const MESSAGE = {
  cannotSave: `Notoak could not save to ${FOLDER}. Check that the folder exists and that you can write to it.`,
  changed:
    "This note changed somewhere else. Your version was saved as a new note.",
};
const NEW_NAME = /^\/home\/me\/Notoak\/\d{8}-\d{6}-\d{3}\.txt$/;

type Disk = {
  files: Map<string, string>;
  times: Map<string, number>;
  reads: string[];
  writes: string[];
  store: Map<string, unknown>;
  asked: string[];
  // How many names asked for from now on are in use.
  namesInUse: number;
  failWrite: (path: string) => boolean;
  duringRead?: () => Promise<void>;
  duringWrite?: () => Promise<void>;
  duringList?: () => Promise<void>;
  // What a write leaves in the file, to play a write that goes wrong.
  written: (path: string, text: string) => string;
  isPlaced: boolean;
};

// On Windows the engine hands a path on with a drive and backslashes.
function local(path: string): string {
  return path.replace(/^[A-Z]:/, "").replaceAll("\\", "/");
}

function parent(path: string): string {
  return path.slice(0, path.lastIndexOf("/"));
}

// Answers the engine's calls from memory: the notes folder, the mod's store and the pane.
function engine(
  on: On,
  files: Record<string, string> = {},
  env: Record<string, string> = { HOME: "/home/me" },
): Disk {
  const disk: Disk = {
    files: new Map(
      Object.entries(files).map(([name, text]) => [`${FOLDER}/${name}`, text]),
    ),
    times: new Map(),
    reads: [],
    writes: [],
    store: new Map(),
    asked: [],
    namesInUse: 0,
    failWrite: () => false,
    written: (_, text) => text,
    isPlaced: true,
  };
  let clock = 1;
  for (const path of disk.files.keys()) disk.times.set(path, clock++);

  mock.env(on, env);
  on("store.get", (_, e) => ({ value: disk.store.get(e.key) }));
  on("store.set", (_, e) => {
    disk.store.set(e.key, e.value);
    return { value: undefined };
  });
  on("store.delete", (_, e) => {
    disk.store.delete(e.key);
    return { value: undefined };
  });
  on("fs.list", async (_, e) => {
    await disk.duringList?.();
    const value = [...disk.files]
      .filter(([path]) => parent(path) === local(e.path))
      .map(([path, text]) => ({
        name: path.slice(parent(path).length + 1),
        kind: "file" as const,
        size: text.length,
        mtimeMs: disk.times.get(path) ?? 0,
        isLink: false,
      }));
    return { value };
  });
  on("fs.exists", (_, e) => {
    disk.asked.push(local(e.path));
    return { value: disk.namesInUse-- > 0 || disk.files.has(local(e.path)) };
  });
  on("fs.read", async (_, e) => {
    await disk.duringRead?.();
    disk.reads.push(local(e.path));
    const text = disk.files.get(local(e.path));
    return text === undefined ? { deny: "ENOENT" } : { value: text };
  });
  on("fs.write", async (_, e) => {
    await disk.duringWrite?.();
    const path = local(e.path);
    if (disk.failWrite(path)) return { deny: "EACCES" };
    disk.writes.push(path);
    disk.files.set(path, disk.written(path, e.text));
    disk.times.set(path, clock++);
    return { value: undefined };
  });
  on("command.register", () => ({ value: { command: "note" } }));
  on("ui.open", () => ({
    value: disk.isPlaced
      ? { isPlaced: true }
      : { isPlaced: false, reason: "no-surface" },
  }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  return disk;
}

async function open(
  $: Engine,
  surface: "terminal" | "desktop" = "desktop",
  cwd = "/",
) {
  await $.session.start({ cwd, surface: "desktop", isInteractive: true });
  await $.command.run(noteCommand(""));
  return $.ui.mount({
    plugin: "notoak",
    component: "Pane",
    requestId: "notoak",
    surface,
    props: {
      title: "Notoak",
      isFocused: false,
      bodyColumns: 60,
      placement: "dock",
      scroll: { offset: 0, bodyRows: 30 },
      view: {},
    },
  });
}

function noteCommand(args: string) {
  return {
    command: "note",
    args,
    origin: { kind: "composer" },
    presentation: { isFullscreen: true, columns: 120 },
  } as const;
}

type Pane = Mounted<"terminal" | "desktop", "Pane">;

async function field(ui: Pane, name: "Title" | "Text" | "Search notes") {
  const inputs = await ui.findAll({ type: "Input" });
  const found = inputs.find(({ key }) => key?.startsWith(name));
  return { key: found?.key ?? "", value: found?.props.value };
}

async function type(
  ui: Pane,
  name: "Title" | "Text" | "Search notes",
  text: string,
) {
  await ui.input({ key: (await field(ui, name)).key, text, kind: "change" });
}

async function enter(ui: Pane, name: "Title" | "Text", text: string) {
  await ui.input({ key: (await field(ui, name)).key, text, kind: "submit" });
}

// An input made inside another one ends only after it: let it reach the module without waiting.
async function delivered() {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

async function shows(ui: Pane, text: string) {
  const texts = await ui.findAll({ type: "Text" });
  return texts.some((found) => found.text === text);
}

async function titles(ui: Pane) {
  const buttons = await ui.findAll({ type: "Button" });
  return buttons
    .filter(({ key }) => key?.endsWith(".txt"))
    .map(({ props }) => props.label);
}

async function expectFields(ui: Pane, title: string, text: string) {
  expect((await field(ui, "Title")).value).toBe(title);
  expect((await field(ui, "Text")).value).toBe(text);
}

for (const surface of ["terminal", "desktop"] as const) {
  test(`Enter in either field saves a new note (${surface})`, async ($, on) => {
    const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
    const ui = await open($, surface);

    await type(ui, "Title", "A");
    await type(ui, "Text", "b");
    await enter(ui, "Text", "b");
    expect(disk.writes).toHaveLength(1);
    expect(disk.writes[0]).toMatch(NEW_NAME);
    expect(disk.files.get(disk.writes[0] ?? "")).toBe("A\n\nb\n");
    expect(await shows(ui, "Saved")).toBe(true);
    await expectFields(ui, "", "");
    expect(await titles(ui)).toEqual(["A", "Old"]);
    expect(disk.store.has("unsaved")).toBe(false);

    await enter(ui, "Title", "Second");
    expect(await titles(ui)).toEqual(["Second", "A", "Old"]);
    expect(await shows(ui, "Saved")).toBe(true);
    await type(ui, "Title", "x");
    expect(await shows(ui, "Saved")).toBe(false);
  });
}

test("Enter with empty fields, or only spaces, writes nothing", async ($, on) => {
  const disk = engine(on);
  const ui = await open($);
  await enter(ui, "Title", "");
  await enter(ui, "Text", "");
  await enter(ui, "Text", "  \n ");
  expect(disk.writes).toEqual([]);
  expect(await shows(ui, "Saved")).toBe(false);
});

test("a name in use is never overwritten", async ($, on) => {
  const disk = engine(on);
  disk.namesInUse = 2;
  const ui = await open($);
  await enter(ui, "Title", "A");
  expect(disk.asked).toHaveLength(3);
  expect(new Set(disk.asked).size).toBe(3);
  expect(disk.writes).toEqual([disk.asked[2]]);
});

test("editing changes that file, keeps its line endings and creates no other", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\r\n\nold text\r\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await expectFields(ui, "Old", "old text");
  expect(await ui.find({ key: "Archive" })).toBeDefined();

  await type(ui, "Title", "New");
  await enter(ui, "Text", "new text\nline 2");
  expect([...disk.files]).toEqual([
    [`${FOLDER}/${NOTE}`, "New\r\n\r\nnew text\r\nline 2\r\n"],
  ]);
  expect(await shows(ui, "Saved")).toBe(true);
  await expectFields(ui, "", "");
  expect(await ui.find({ key: "Archive" })).toBeUndefined();
});

test("a note that was opened but not changed is not written", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n\n\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await enter(ui, "Text", "old text");
  expect(disk.writes).toEqual([]);
  await expectFields(ui, "", "");
});

test("an edit that empties both fields writes nothing", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await type(ui, "Title", "");
  await enter(ui, "Text", "");
  expect(disk.writes).toEqual([]);
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("Old\n\nold text\n");
});

for (const [how, change] of [
  [
    "changed",
    (disk: Disk) =>
      void disk.files.set(`${FOLDER}/${NOTE}`, "Other\n\nother\n"),
  ],
  ["removed", (disk: Disk) => void disk.files.delete(`${FOLDER}/${NOTE}`)],
] as const) {
  test(`saving an edit of a note ${how} elsewhere makes a new note`, async ($, on) => {
    const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
    const ui = await open($);
    await ui.press({ key: NOTE });
    change(disk);
    const before = disk.files.get(`${FOLDER}/${NOTE}`);

    await enter(ui, "Text", "mine");
    expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe(before);
    expect(disk.writes).toHaveLength(1);
    expect(disk.writes[0]).toMatch(NEW_NAME);
    expect(disk.files.get(disk.writes[0] ?? "")).toBe("Old\n\nmine\n");
    expect(await shows(ui, MESSAGE.changed)).toBe(true);
  });
}

test("a failed save keeps the typed text and says so", async ($, on) => {
  const disk = engine(on);
  disk.failWrite = () => true;
  const ui = await open($);
  await type(ui, "Title", "A");
  await enter(ui, "Text", "b");
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
  await expectFields(ui, "A", "b");
  expect(disk.store.get("unsaved")).toEqual({ title: "A", text: "b" });

  disk.failWrite = () => false;
  await enter(ui, "Text", "b");
  expect(disk.files.size).toBe(1);
  expect(await shows(ui, "Saved")).toBe(true);
});

test("archive copies, checks, then empties the original", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\r\n\r\nold text\r\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await ui.press({ key: "Archive" });
  expect(disk.writes).toEqual([
    `${FOLDER}/archive/${NOTE}`,
    `${FOLDER}/${NOTE}`,
  ]);
  expect(disk.files.get(`${FOLDER}/archive/${NOTE}`)).toBe(
    "Old\r\n\r\nold text\r\n",
  );
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("");
  expect(await shows(ui, "Note archived")).toBe(true);
  expect(await titles(ui)).toEqual([]);
  await type(ui, "Search notes", "old");
  expect(await titles(ui)).toEqual([]);
});

test("archive takes the next free name and leaves an earlier copy alone", async ($, on) => {
  const disk = engine(on, {
    [NOTE]: "Old\n\n\n",
    [`archive/${NOTE}`]: "Earlier\n\n\n",
  });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await ui.press({ key: "Archive" });
  expect(disk.files.get(`${FOLDER}/archive/${NOTE}`)).toBe("Earlier\n\n\n");
  expect(disk.files.get(`${FOLDER}/archive/20260101-090000-001.txt`)).toBe(
    "Old\n\n\n",
  );
});

test("archive saves an unsaved edit first", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await type(ui, "Text", "edited");
  await ui.press({ key: "Archive" });
  expect(disk.files.get(`${FOLDER}/archive/${NOTE}`)).toBe("Old\n\nedited\n");
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("");
});

test("archive of an edit that changed elsewhere stops", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await type(ui, "Text", "edited");
  disk.files.set(`${FOLDER}/${NOTE}`, "Other\n\nother\n");
  await ui.press({ key: "Archive" });
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("Other\n\nother\n");
  expect(disk.files.has(`${FOLDER}/archive/${NOTE}`)).toBe(false);
  expect(await shows(ui, MESSAGE.changed)).toBe(true);
});

const ARCHIVE_STEPS: [string, (disk: Disk) => void][] = [
  [
    "step 1 fails",
    (disk) => (disk.failWrite = (path) => path.includes("/archive/")),
  ],
  [
    "step 2 fails",
    (disk) =>
      (disk.written = (path, text) =>
        path.includes("/archive/") ? "half" : text),
  ],
  [
    "step 3 fails",
    (disk) => (disk.failWrite = (path) => path === `${FOLDER}/${NOTE}`),
  ],
];
for (const [step, breakIt] of ARCHIVE_STEPS) {
  test(`when archive ${step} the original still holds the note`, async ($, on) => {
    const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
    const ui = await open($);
    await ui.press({ key: NOTE });
    breakIt(disk);
    await ui.press({ key: "Archive" });
    expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("Old\n\nold text\n");
    expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
    await expectFields(ui, "Old", "old text");
    expect(await titles(ui)).toEqual(["Old"]);
  });
}

test("choosing another note saves unsaved text first", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await type(ui, "Title", "Unsaved");
  await ui.press({ key: NOTE });
  expect(disk.files.get(disk.writes[0] ?? "")).toBe("Unsaved\n\n\n");
  await expectFields(ui, "Old", "old text");
  expect(await shows(ui, "Saved")).toBe(true);
  expect(await titles(ui)).toEqual(["Unsaved", "Old"]);
});

test("choosing another note while nothing can be saved keeps the typed text", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  disk.failWrite = () => true;
  const ui = await open($);
  await type(ui, "Title", "Unsaved");
  await ui.press({ key: NOTE });
  await expectFields(ui, "Unsaved", "");
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
});

test("unsaved text is stored on every change and shown again", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  disk.store.set("unsaved", { title: "From before", text: "typed" });
  const ui = await open($);
  await expectFields(ui, "From before", "typed");

  await type(ui, "Text", "typed more");
  expect(disk.store.get("unsaved")).toEqual({
    title: "From before",
    text: "typed more",
  });
  await $.session.start({ cwd: "/", surface: "desktop", isInteractive: true });
  await expectFields(ui, "From before", "typed more");
  expect(disk.writes).toEqual([]);
});

test("opening the panel leaves what another session stored", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  disk.store.set("unsaved", { title: "Another session", text: "" });
  await $.command.run(noteCommand(""));
  await ui.press({ key: NOTE });
  await enter(ui, "Text", "old text");
  expect(disk.store.get("unsaved")).toEqual({
    title: "Another session",
    text: "",
  });
});

test("an unsaved edit shown again still saves to its note", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const loaded = { name: NOTE, title: "Old", text: "old text" };
  disk.store.set("unsaved", { title: "Old", text: "edited", loaded });
  const ui = await open($);
  await enter(ui, "Text", "edited");
  expect([...disk.files]).toEqual([[`${FOLDER}/${NOTE}`, "Old\n\nedited\n"]]);
});

test("search narrows the list by title and text", async ($, on) => {
  engine(on, {
    [NOTE]: "Old\n\nold text\n",
    "todo.txt": "Other\n\nsomething\n",
  });
  const ui = await open($);
  await type(ui, "Search notes", "SOMETHING");
  expect(await titles(ui)).toEqual(["Other"]);
  await type(ui, "Search notes", "zzz");
  expect(await titles(ui)).toEqual([]);
  expect(await shows(ui, "No notes match “zzz”.")).toBe(true);
});

test("an entry is its shown title and up to three lines of text", async ($, on) => {
  engine(on, { [NOTE]: "\n\nfirst\nsecond\nthird\nfourth\nfifth\n" });
  const ui = await open($);
  expect(await titles(ui)).toEqual(["first"]);
  expect(await shows(ui, "  fourth")).toBe(true);
  expect(await shows(ui, "  first")).toBe(false);
  expect(await shows(ui, "  fifth")).toBe(false);
});

test("a note too long for a field is listed but cannot be opened", async ($, on) => {
  engine(on, { [NOTE]: `Long\n\n${"x".repeat(16384)}\n` });
  const ui = await open($);
  expect(await shows(ui, "Long")).toBe(true);
  expect(await titles(ui)).toEqual([]);
});

test("a control character cannot stop the pane from being drawn", async ($, on) => {
  const escape = String.fromCharCode(27);
  const disk = engine(on, {
    [NOTE]: `Red ${escape}[31m\n\nx${escape}y\tz\n`,
    "tab.txt": "Tab\n\na\tb\n",
  });
  const ui = await open($);
  expect(await shows(ui, "Red [31m")).toBe(true);
  expect(await shows(ui, "  xy z")).toBe(true);
  expect(await titles(ui)).toEqual(["Tab"]);

  await ui.press({ key: "tab.txt" });
  await expectFields(ui, "Tab", "a\tb");
  await enter(ui, "Text", `a\tb${escape}c`);
  expect(disk.files.get(`${FOLDER}/tab.txt`)).toBe("Tab\n\na\tbc\n");
  await type(ui, "Search notes", escape);
  expect(await shows(ui, "Notoak")).toBe(true);
});

test("text the host refuses cannot stop the pane from being drawn", async ($, on) => {
  const image = String.fromCodePoint(0x10eeee);
  const mark = String.fromCharCode(0x305);
  engine(on, { [NOTE]: `${mark}Title${image}\n\n${mark}text\n` });
  const ui = await open($);
  expect(await shows(ui, "Title")).toBe(true);
});

for (const button of [NOTE, "Archive"]) {
  test(`text typed while ${button} is being worked on stays`, async ($, on) => {
    const disk = engine(on, {
      [NOTE]: "Old\n\nold text\n",
      "other.txt": "Other\n\n\n",
    });
    const ui = await open($);
    if (button === "Archive") await ui.press({ key: NOTE });
    const title = await field(ui, "Title");
    // The next file call is slow enough to type during it.
    disk.duringRead = async () => {
      disk.duringRead = undefined;
      await ui.input({
        key: title.key,
        text: "typed meanwhile",
        kind: "change",
      });
    };
    await ui.press({ key: button });
    expect((await field(ui, "Title")).value).toBe("typed meanwhile");
    expect(disk.store.get("unsaved")).toMatchObject({
      title: "typed meanwhile",
    });
  });
}

test("no notes yet", async ($, on) => {
  engine(on, { "empty.txt": "", "spaces.txt": " \n ", "other.md": "x" });
  const ui = await open($);
  expect(await shows(ui, `No notes yet. Notes are kept in ${FOLDER}.`)).toBe(
    true,
  );
});

for (const [setting, inUse] of [
  ["/my notes", "/my notes"],
  ["~/my-notes", "/home/me/my-notes"],
  ["my-notes", "/home/me/my-notes"],
  ["  ", FOLDER],
] as const) {
  test(
    `the folder setting "${setting}"`,
    { options: { folder: setting } },
    async ($, on) => {
      const disk = engine(on);
      const ui = await open($);
      expect(await shows(ui, `No notes yet. Notes are kept in ${inUse}.`)).toBe(
        true,
      );
      await enter(ui, "Title", "A");
      expect(parent(disk.writes[0] ?? "")).toBe(inUse);
    },
  );
}

test("a second opening re-reads no file that did not change", async ($, on) => {
  const files = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [`n${i}.txt`, `Note ${i}\n\ntext\n`]),
  );
  const disk = engine(on, files);
  const ui = await open($);
  await $.command.run(noteCommand(""));
  expect(await titles(ui)).toHaveLength(300);
  expect(disk.reads).toHaveLength(300);

  disk.files.set(`${FOLDER}/n7.txt`, "Changed\n\ntext\n");
  disk.times.set(`${FOLDER}/n7.txt`, 1000);
  await $.command.run(noteCommand(""));
  expect(disk.reads.slice(300)).toEqual([`${FOLDER}/n7.txt`]);
  expect((await titles(ui))[0]).toBe("Changed");
});

test("/note replies only when the pane cannot be shown, and for the person alone", async ($, on) => {
  const disk = engine(on);
  await open($);
  expect(await $.command.run(noteCommand(""))).toMatchObject({
    isTextDisplayOnly: true,
  });
  disk.isPlaced = false;
  expect(await $.command.run(noteCommand("secret"))).toMatchObject({
    text: "Notoak could not open its panel here.",
    isTextDisplayOnly: true,
  });
});

test("a session start reads no note", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  await $.session.start({ cwd: "/", surface: "desktop", isInteractive: true });
  expect(disk.reads).toEqual([]);
});

test("a note entered while the list is loaded after a save is saved too", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "terminal");
  let second: Promise<void> | undefined;
  disk.duringList = async () => {
    disk.duringList = undefined;
    second = enter(ui, "Title", "B");
  };
  await enter(ui, "Title", "A");
  await second;
  expect([...disk.files.values()].sort()).toEqual(["A\n\n\n", "B\n\n\n"]);
  await expectFields(ui, "", "");
});

test("an Enter while a save is running saves what was typed meanwhile", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "terminal");
  const { key } = await field(ui, "Title");
  let meanwhile: Promise<void> | undefined;
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    meanwhile = ui.input({ key, text: "A and B", kind: "submit" });
    await delivered();
  };
  await ui.input({ key, text: "A", kind: "submit" });
  await meanwhile;
  expect([...disk.files.values()]).toEqual(["A and B\n\n\n"]);
  await expectFields(ui, "", "");
  expect(await shows(ui, "Saved")).toBe(true);
});

test("a second Enter on the same text saves one note", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "terminal");
  const { key } = await field(ui, "Title");
  let meanwhile: Promise<void> | undefined;
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    meanwhile = ui.input({ key, text: "A", kind: "submit" });
    await delivered();
  };
  await ui.input({ key, text: "A", kind: "submit" });
  await meanwhile;
  expect([...disk.files.values()]).toEqual(["A\n\n\n"]);
  expect(await shows(ui, "Saved")).toBe(true);
});

test("an Enter during an archive does not bring the note back", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($, "terminal");
  await ui.press({ key: NOTE });
  const { key } = await field(ui, "Text");
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    await ui.input({ key, text: "old text", kind: "submit" });
  };
  await ui.press({ key: "Archive" });
  expect(disk.files.size).toBe(2);
  expect(await titles(ui)).toEqual([]);
  expect(await shows(ui, "Note archived")).toBe(true);
});

test("a text ending in a line break that is typed on saves to the same note", async ($, on) => {
  const disk = engine(on);
  const ui = await open($);
  await type(ui, "Title", "A");
  const { key } = await field(ui, "Text");
  let meanwhile: Promise<void> | undefined;
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    meanwhile = ui.input({ key, text: "b\nmore", kind: "change" });
    await delivered();
  };
  await ui.input({ key, text: "b\n", kind: "submit" });
  await meanwhile;
  await expectFields(ui, "A", "b\nmore");
  await enter(ui, "Text", "b\nmore");
  expect([...disk.files.values()]).toEqual(["A\n\nb\nmore\n"]);
  expect(await shows(ui, "Saved")).toBe(true);
});

test("text typed before an archive fails still saves to its note", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await type(ui, "Text", "edited");
  const { key } = await field(ui, "Text");
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    await ui.input({ key, text: "edited more", kind: "change" });
  };
  disk.failWrite = (path) => path.includes("/archive/");
  await ui.press({ key: "Archive" });
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
  await enter(ui, "Text", "edited more");
  expect([...disk.files]).toEqual([
    [`${FOLDER}/${NOTE}`, "Old\n\nedited more\n"],
  ]);
});

test("a change saved elsewhere during an archive is kept", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  disk.written = (path, text) => {
    if (path.includes("/archive/")) {
      disk.files.set(`${FOLDER}/${NOTE}`, "Old\n\nnewer\n");
    }
    return text;
  };
  await ui.press({ key: "Archive" });
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("Old\n\nnewer\n");
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
});

test("a note that is not UTF-8 is listed but never written", async ($, on) => {
  const lossy = `Caf${String.fromCharCode(0xfffd)}\n\ntext\n`;
  const disk = engine(on, { [NOTE]: lossy, "other.txt": "Other\n\n\n" });
  const ui = await open($);
  expect(await titles(ui)).toEqual(["Other"]);
  await ui.press({ key: "other.txt" });
  disk.files.set(`${FOLDER}/other.txt`, lossy);
  await ui.press({ key: "Archive" });
  expect(disk.writes).toEqual([]);
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
});

for (const [cwd, env, inUse] of [
  ["/project", { HOME: "/home/me", USERPROFILE: "C:\\Users\\me" }, FOLDER],
  [
    "C:\\project",
    { HOME: "/home/me", USERPROFILE: "C:\\Users\\me" },
    "C:\\Users\\me\\Notoak",
  ],
] as const) {
  test(`the home folder of a session in ${cwd}`, async ($, on) => {
    engine(on, {}, env);
    const ui = await open($, "desktop", cwd);
    expect(await shows(ui, `No notes yet. Notes are kept in ${inUse}.`)).toBe(
      true,
    );
  });
}

test("a row is not cut through a character", async ($, on) => {
  const emoji = String.fromCodePoint(0x1f600);
  engine(on, { [NOTE]: `${"x".repeat(55)}${emoji}yz\n` });
  const ui = await open($);
  expect(await titles(ui)).toEqual([`${"x".repeat(55)}${emoji}`]);
});

test("Enter on only spaces draws them again", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "terminal");
  const before = await field(ui, "Title");
  await enter(ui, "Title", "  ");
  const after = await field(ui, "Title");
  expect(after.key === before.key).toBe(false);
  expect(after.value).toBe("  ");
  expect(disk.writes).toEqual([]);
});
