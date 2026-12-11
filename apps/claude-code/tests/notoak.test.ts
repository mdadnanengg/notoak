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
  // The paths written, as the panel gave them.
  rawWrites: string[];
  store: Map<string, unknown>;
  asked: string[];
  // How many names asked for from now on are in use.
  namesInUse: number;
  failWrite: (path: string) => boolean;
  failList: (path: string) => boolean;
  // Every folder the panel listed.
  listed: string[];
  duringRead?: () => Promise<void>;
  duringWrite?: () => Promise<void>;
  duringList?: () => Promise<void>;
  // What a write leaves in the file, to play a write that goes wrong.
  written: (path: string, text: string) => string;
  isPlaced: boolean;
  // Whether the engine says the pane is shown.
  isShown: boolean;
  closed: string[];
  opened: { id: string; title?: string; focus?: true }[];
};

// On Windows the engine hands a path on with a drive and backslashes.
function local(path: string): string {
  return fromDrive(path)
    .replace(/^[A-Z]:/, "")
    .replaceAll("\\", "/");
}

// Elsewhere the engine takes a Windows path as relative and puts its own folder in front.
function fromDrive(path: string): string {
  return path.slice(Math.max(path.search(/[A-Z]:\\/), 0));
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
    rawWrites: [],
    store: new Map(),
    asked: [],
    namesInUse: 0,
    failWrite: () => false,
    failList: () => false,
    listed: [],
    written: (_, text) => text,
    isPlaced: true,
    isShown: false,
    closed: [],
    opened: [],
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
    const at = local(e.path);
    disk.listed.push(at);
    if (disk.failList(at)) return { deny: "EACCES" };
    const files = [...disk.files]
      .filter(([path]) => parent(path) === at)
      .map(([path, text]) => ({
        name: path.slice(at.length + 1),
        kind: "file" as const,
        size: text.length,
        mtimeMs: disk.times.get(path) ?? 0,
        isLink: false,
      }));
    // The folders on the way to deeper files.
    const folders = new Set(
      [...disk.files.keys()]
        .filter((path) => path.startsWith(`${at}/`) && parent(path) !== at)
        .map((path) => path.slice(at.length + 1).split("/")[0] ?? ""),
    );
    const dirs = [...folders].map((name) => ({
      name,
      kind: "dir" as const,
      size: 0,
      mtimeMs: 0,
      isLink: false,
    }));
    return { value: [...dirs, ...files] };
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
    disk.rawWrites.push(e.path);
    disk.files.set(path, disk.written(path, e.text));
    disk.times.set(path, clock++);
    return { value: undefined };
  });
  on("command.register", () => ({ value: { command: "note" } }));
  on("ui.open", (_, e) => {
    disk.opened.push({ id: e.id, title: e.title, focus: e.focus });
    return {
      value: disk.isPlaced
        ? { isPlaced: true }
        : { isPlaced: false, reason: "no-surface" },
    };
  });
  on("ui.panes", () => ({
    value: disk.isShown
      ? [
          {
            id: "notoak",
            title: "Notoak",
            isShown: true,
            isFocused: false,
            isPlaced: true,
          },
        ]
      : [],
  }));
  on("ui.close", (_, e) => {
    disk.closed.push(e.id);
    disk.isShown = false;
    return { value: undefined };
  });
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  return disk;
}

async function open(
  $: Engine,
  surface: "terminal" | "desktop" = "terminal",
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

async function shows(ui: Pane, text: string) {
  const texts = await ui.findAll({ type: "Text" });
  return texts.some((found) => found.text === text);
}

async function titles(ui: Pane) {
  const buttons = await ui.findAll({ type: "Button" });
  return buttons
    .filter(({ key }) => key?.endsWith(".txt"))
    .map(({ text }) => text);
}

async function expectFields(ui: Pane, title: string, text: string) {
  // The desktop's closed box has no title field.
  expect((await field(ui, "Title")).value ?? "").toBe(title);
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

    await enter(ui, surface === "desktop" ? "Text" : "Title", "Second");
    expect(await titles(ui)).toEqual(["Second", "A", "Old"]);
    expect(await shows(ui, "Saved")).toBe(true);
    await type(ui, "Text", "x");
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
  expect(await shows(ui, "fourth")).toBe(true);
  expect(await ui.findAll({ type: "Text", text: /^first$/ })).toHaveLength(1);
  expect(await shows(ui, "fifth")).toBe(false);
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
  expect(await shows(ui, "xy z")).toBe(true);
  expect(await titles(ui)).toEqual(["Tab"]);

  await ui.press({ key: "tab.txt" });
  await expectFields(ui, "Tab", "a\tb");
  await enter(ui, "Text", `a\tb${escape}c`);
  expect(disk.files.get(`${FOLDER}/tab.txt`)).toBe("Tab\n\na\tbc\n");
  await type(ui, "Search notes", escape);
  expect((await field(ui, "Title")).key).toMatch(/^Title/);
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
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($, "terminal");
  await type(ui, "Title", "A");
  let second: Promise<unknown> | undefined;
  disk.duringList = async () => {
    disk.duringList = undefined;
    const { key } = await field(ui, "Title");
    const written = new Promise<void>((resolve) => {
      disk.duringWrite = async () => resolve();
    });
    second = ui.input({ key, text: "B", kind: "submit" });
    await written;
  };
  await ui.press({ key: NOTE });
  await second;
  expect([...disk.files.values()]).toEqual(["B\n\nold text\n", "A\n\n\n"]);
  await expectFields(ui, "", "");
});

test("an Enter while a save is running saves what was typed meanwhile", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($, "terminal");
  await type(ui, "Title", "A");
  const { key } = await field(ui, "Title");
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    await ui.input({ key, text: "A and B", kind: "submit" });
  };
  await ui.press({ key: NOTE });
  expect([...disk.files.values()]).toEqual([
    "Old\n\nold text\n",
    "A and B\n\n\n",
  ]);
  await expectFields(ui, "", "");
  expect(await shows(ui, "Saved")).toBe(true);
});

test("an Enter on text that is already being saved does nothing more", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($, "terminal");
  await type(ui, "Title", "A");
  const { key } = await field(ui, "Title");
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    await ui.input({ key, text: "A", kind: "submit" });
  };
  await ui.press({ key: NOTE });
  expect(disk.files.size).toBe(2);
  await expectFields(ui, "Old", "old text");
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
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await type(ui, "Title", "A");
  await type(ui, "Text", "b\n");
  const { key } = await field(ui, "Text");
  disk.duringWrite = async () => {
    disk.duringWrite = undefined;
    await ui.input({ key, text: "b\nmore", kind: "change" });
  };
  await ui.press({ key: NOTE });
  await expectFields(ui, "A", "b\nmore");
  await enter(ui, "Text", "b\nmore");
  expect([...disk.files.values()]).toEqual([
    "Old\n\nold text\n",
    "A\n\nb\nmore\n",
  ]);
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

for (const surface of ["terminal", "desktop"] as const) {
  test(`the button in the prompt's footer opens the panel as /note does (${surface})`, async ($, on) => {
    const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
    const ui = await open($, surface);
    const footer = await $.ui.mount({
      plugin: "notoak",
      component: "SessionMode",
      surface,
      props: { modes: ["focus"] },
    });
    const buttons = await footer.findAll({ type: "Button" });
    expect(buttons.map(({ text }) => text)).toEqual(["Notoak"]);
    expect(await footer.keepsBeneath()).toBe(true);

    await type(ui, "Title", "unsaved");
    disk.files.set(`${FOLDER}/added.txt`, "Added\n");
    await footer.press({ key: "open" });
    expect(disk.opened).toHaveLength(2);
    expect(disk.opened[1]).toEqual(disk.opened[0]);
    expect(disk.opened[1]).toEqual({
      id: "notoak",
      title: "Notoak",
      focus: true,
    });
    expect(await titles(ui)).toContain("Added");
    expect((await field(ui, "Title")).value).toBe("unsaved");
    expect(disk.writes).toEqual([]);
  });
}

test("drawing the button in the prompt's footer reads no note", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  await $.session.start({ cwd: "/", surface: "desktop", isInteractive: true });
  const footer = await $.ui.mount({
    plugin: "notoak",
    component: "SessionMode",
    surface: "desktop",
    props: { modes: [] },
  });
  expect(await footer.find({ key: "open" })).toBeDefined();
  expect(disk.reads).toEqual([]);
});

test("the save button saves what is typed (desktop)", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "desktop");
  await type(ui, "Title", "A");
  await type(ui, "Text", "b");
  await ui.press({ key: "save" });
  expect([...disk.files.values()]).toEqual(["A\n\nb\n"]);
  expect(await shows(ui, "Saved")).toBe(true);
  await expectFields(ui, "", "");
});

test("there is one save button on the desktop and none in the terminal", async ($, on) => {
  engine(on);
  const desktop = await open($, "desktop");
  expect(await desktop.findAll({ type: "Button", key: "save" })).toHaveLength(
    1,
  );
  const hints = (await desktop.findAll({ type: "Input" })).map(
    ({ props }) => props.submitLabel,
  );
  expect(hints).toEqual([undefined, undefined, undefined]);
  const terminal = await open($, "terminal");
  expect(await terminal.find({ key: "save" })).toBeUndefined();
});

for (const title of ["   ", String.fromCharCode(0x301), "\t"]) {
  test(`a title with nothing to see is still drawn (${JSON.stringify(title)})`, async ($, on) => {
    engine(on, { [NOTE]: `${title}\n\ntext\n` });
    const ui = await open($);
    expect(await shows(ui, "text")).toBe(true);
    await ui.press({ key: NOTE });
    await expectFields(ui, title, "text");
  });
}

for (const [bodyColumns, width] of [
  [79, undefined],
  [80, "48%"],
] as const) {
  test(`cards in a panel of ${bodyColumns} columns`, async ($, on) => {
    engine(on, { [NOTE]: "Old\n\nold text\n" });
    const ui = await open($, "desktop");
    await ui.redraw({
      title: "Notoak",
      isFocused: false,
      bodyColumns,
      placement: "dock",
      scroll: { offset: 0, bodyRows: 30 },
      view: {},
    });
    const boxes = await ui.findAll({ type: "Box" });
    const cards = boxes.filter(({ props }) => props.borderStyle === "round");
    expect(cards).toHaveLength(2);
    expect(cards[1]?.props.width).toBe(width);
  });
}

test("the button in the prompt's footer closes a shown panel and keeps the text", async ($, on) => {
  const disk = engine(on);
  const ui = await open($);
  const footer = await $.ui.mount({
    plugin: "notoak",
    component: "SessionMode",
    surface: "desktop",
    props: { modes: [] },
  });
  await type(ui, "Title", "unsaved");
  disk.isShown = true;
  await footer.press({ key: "open" });
  expect(disk.closed).toEqual(["notoak"]);
  expect(disk.opened).toHaveLength(1);
  expect(disk.store.get("unsaved")).toEqual({ title: "unsaved", text: "" });

  await footer.press({ key: "open" });
  expect(disk.closed).toHaveLength(1);
  expect(disk.opened).toHaveLength(2);
  await expectFields(ui, "unsaved", "");
});

test("Edit on a card loads its note", async ($, on) => {
  engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: `${NOTE} Edit` });
  await expectFields(ui, "Old", "old text");
});

test("Archive on a card archives its note and leaves the fields alone", async ($, on) => {
  const disk = engine(on, {
    [NOTE]: "Old\n\nold text\n",
    "other.txt": "Other\n\n\n",
  });
  const ui = await open($);
  await type(ui, "Title", "unsaved");
  await ui.press({ key: `${NOTE} Archive` });
  expect(disk.files.get(`${FOLDER}/archive/${NOTE}`)).toBe("Old\n\nold text\n");
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("");
  expect(await shows(ui, "Note archived")).toBe(true);
  expect(await titles(ui)).toEqual(["Other"]);
  await expectFields(ui, "unsaved", "");
  expect(disk.store.get("unsaved")).toEqual({ title: "unsaved", text: "" });
});

test("Archive on the card of the note being edited saves the edit first", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  await ui.press({ key: NOTE });
  await type(ui, "Text", "edited");
  await ui.press({ key: `${NOTE} Archive` });
  expect(disk.files.get(`${FOLDER}/archive/${NOTE}`)).toBe("Old\n\nedited\n");
  await expectFields(ui, "", "");
});

test("a failed Archive on a card changes nothing and says so", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  const ui = await open($);
  disk.failWrite = (path) => path.includes("/archive/");
  await type(ui, "Title", "unsaved");
  await ui.press({ key: `${NOTE} Archive` });
  expect(disk.files.get(`${FOLDER}/${NOTE}`)).toBe("Old\n\nold text\n");
  expect(await shows(ui, MESSAGE.cannotSave)).toBe(true);
  await expectFields(ui, "unsaved", "");
});

test("a card offers only what is safe for its note", async ($, on) => {
  const lossy = `Caf${String.fromCharCode(0xfffd)}\n`;
  const long = `Long\n\n${"x".repeat(16384)}\n`;
  const disk = engine(on, { "lossy.txt": lossy, "long.txt": long });
  const ui = await open($, "desktop");
  const buttons = await ui.findAll({ type: "Button" });
  expect(buttons.map(({ key }) => key)).toEqual(["save", "long.txt Archive"]);
  await ui.press({ key: "long.txt Archive" });
  const copy = [...disk.files.keys()].find((path) =>
    path.includes("/archive/"),
  );
  expect(disk.files.get(copy ?? "")).toBe(long);
});

test("a line break typed in the title becomes a space", async ($, on) => {
  const disk = engine(on);
  const ui = await open($);
  await enter(ui, "Title", "one\ntwo");
  expect([...disk.files.values()]).toEqual(["one two\n\n\n"]);
});

test("the desktop's box opens when typed in and closes after a save", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "desktop");
  const footer = await $.ui.mount({
    plugin: "notoak",
    component: "SessionMode",
    surface: "desktop",
    props: { modes: [] },
  });
  expect(await ui.findAll({ type: "Input" })).toHaveLength(3);
  await footer.press({ key: "open" });
  expect(await ui.findAll({ type: "Input" })).toHaveLength(2);
  expect(await ui.find({ key: "save" })).toBeUndefined();

  const { key } = await field(ui, "Text");
  await type(ui, "Text", "b");
  expect(await ui.findAll({ type: "Input" })).toHaveLength(3);
  expect((await field(ui, "Text")).key).toBe(key);
  await type(ui, "Title", "A");
  await ui.press({ key: "save" });
  expect([...disk.files.values()]).toEqual(["A\n\nb\n"]);
  expect(await ui.findAll({ type: "Input" })).toHaveLength(2);
  expect(await shows(ui, "Saved")).toBe(true);
});

test("save on an empty open box closes it and writes nothing", async ($, on) => {
  const disk = engine(on);
  const ui = await open($, "desktop");
  await ui.press({ key: "save" });
  expect(disk.writes).toEqual([]);
  expect(await ui.findAll({ type: "Input" })).toHaveLength(2);
});

test("the desktop's box is open for unsaved text, a chosen note and a failed save", async ($, on) => {
  const disk = engine(on, { [NOTE]: "Old\n\nold text\n" });
  disk.store.set("unsaved", { title: "", text: "typed" });
  await $.session.start({ cwd: "/", surface: "desktop", isInteractive: true });
  const footer = await $.ui.mount({
    plugin: "notoak",
    component: "SessionMode",
    surface: "desktop",
    props: { modes: [] },
  });
  await footer.press({ key: "open" });
  const ui = await open($, "desktop");
  await expectFields(ui, "", "typed");
  disk.failWrite = () => true;
  await ui.press({ key: "save" });
  expect(await ui.findAll({ type: "Input" })).toHaveLength(3);
  disk.failWrite = () => false;
  await ui.press({ key: "save" });
  expect(await ui.findAll({ type: "Input" })).toHaveLength(2);
  await ui.press({ key: NOTE });
  expect(await ui.findAll({ type: "Input" })).toHaveLength(3);
  await expectFields(ui, "Old", "old text");
});

const IN_FOLDERS = {
  [NOTE]: "Top\n\ntop text\n",
  "work/App names.txt": "App names\n\nideas\n- Notoak\n- Oaknote\n",
  "work/meetings/20261201-090000-000.txt": "Monday\n\nagenda\n",
  ".git/notes.txt": "Git\n\n\n",
  "work/.cache/notes.txt": "Cache\n\n\n",
  "archive/old.txt": "Archived\n\n\n",
  "ARCHIVE/older.txt": "Archived too\n\n\n",
  "notes/archive/kept.txt": "Kept\n\n\n",
};

test("notes of every note folder are listed newest first with their folder", async ($, on) => {
  const disk = engine(on, IN_FOLDERS);
  const ui = await open($);
  expect(await titles(ui)).toEqual(["Kept", "Monday", "App names", "Top"]);
  const texts = (await ui.findAll({ type: "Text" })).map(({ text }) => text);
  expect(texts.slice(-12)).toEqual([
    "Kept",
    "notes/archive",
    "Monday",
    "work/meetings",
    "agenda",
    "App names",
    "work",
    "ideas",
    "- Notoak",
    "- Oaknote",
    "Top",
    "top text",
  ]);
  for (const folder of [".git", "work/.cache", "archive", "ARCHIVE"]) {
    expect(disk.listed).not.toContain(`${FOLDER}/${folder}`);
  }
  expect(disk.reads.every((path) => !path.includes("/."))).toBe(true);
});

test("search finds a note in a sub-folder", async ($, on) => {
  engine(on, IN_FOLDERS);
  const ui = await open($);
  await type(ui, "Search notes", "oaknote");
  expect(await titles(ui)).toEqual(["App names"]);
});

test("an edit of a note in a sub-folder is written where it is", async ($, on) => {
  const disk = engine(on, IN_FOLDERS);
  const ui = await open($);
  await ui.press({ key: "work/App names.txt" });
  await expectFields(ui, "App names", "ideas\n- Notoak\n- Oaknote");
  await enter(ui, "Text", "ideas");
  expect(disk.writes).toEqual([`${FOLDER}/work/App names.txt`]);
  expect(disk.files.get(`${FOLDER}/work/App names.txt`)).toBe(
    "App names\n\nideas\n",
  );
});

test("a new note goes to the top folder", async ($, on) => {
  const disk = engine(on, IN_FOLDERS);
  const ui = await open($);
  await enter(ui, "Title", "New");
  expect(disk.writes).toHaveLength(1);
  expect(disk.writes[0]).toMatch(NEW_NAME);
});

test("archive of a note in a sub-folder keeps its path inside archive", async ($, on) => {
  const disk = engine(on, {
    ...IN_FOLDERS,
    "archive/work/meetings/20261201-090000-000.txt": "Earlier\n\n\n",
  });
  const ui = await open($);
  await ui.press({ key: "work/App names.txt Archive" });
  await ui.press({ key: "work/meetings/20261201-090000-000.txt Archive" });
  expect(disk.writes).toEqual([
    `${FOLDER}/archive/work/App names.txt`,
    `${FOLDER}/work/App names.txt`,
    `${FOLDER}/archive/work/meetings/20261201-090000-001.txt`,
    `${FOLDER}/work/meetings/20261201-090000-000.txt`,
  ]);
  expect(disk.files.get(`${FOLDER}/archive/work/App names.txt`)).toBe(
    IN_FOLDERS["work/App names.txt"],
  );
  expect(disk.files.get(`${FOLDER}/work/App names.txt`)).toBe("");
  expect(await titles(ui)).toEqual(["Kept", "Top"]);
});

test("archive gives a title name that is taken a number", async ($, on) => {
  const disk = engine(on, {
    "work/App names.txt": "App names\n\nnew\n",
    "archive/work/App names.txt": "App names\n\nold\n",
    "archive/work/App names 2.txt": "App names\n\nolder\n",
  });
  const ui = await open($);
  await ui.press({ key: "work/App names.txt Archive" });
  expect(disk.files.get(`${FOLDER}/archive/work/App names 3.txt`)).toBe(
    "App names\n\nnew\n",
  );
  expect(disk.files.get(`${FOLDER}/archive/work/App names.txt`)).toBe(
    "App names\n\nold\n",
  );
});

test("a folder that cannot be listed is skipped", async ($, on) => {
  const disk = engine(on, IN_FOLDERS);
  disk.failList = (path) => path === `${FOLDER}/work`;
  const ui = await open($);
  expect(await titles(ui)).toEqual(["Kept", "Top"]);
});

test("on Windows a note in a sub-folder is read and archived with backslashes", async ($, on) => {
  const disk = engine(on, IN_FOLDERS, { USERPROFILE: "C:\\home\\me" });
  const ui = await open($, "terminal", "C:\\");
  await ui.press({ key: "work/App names.txt Archive" });
  expect(disk.rawWrites.map(fromDrive)).toEqual([
    "C:\\home\\me\\Notoak\\archive\\work\\App names.txt",
    "C:\\home\\me\\Notoak\\work\\App names.txt",
  ]);
  expect(disk.files.get(`${FOLDER}/work/App names.txt`)).toBe("");
});
