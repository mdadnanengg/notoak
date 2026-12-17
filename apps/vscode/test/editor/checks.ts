// The checks of issue #50, run inside a test copy of VS Code by ./run.mjs. Each one drives the
// editor through its extension API, as a person would by typing and closing tabs, and then reads
// the notes folder on disk. They run in order on one notes folder; each uses titles of its own.

import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  commands,
  extensions,
  Position,
  TabInputText,
  Uri,
  window,
  workspace,
} from "vscode";
import type { TextDocument, TextEditor } from "vscode";

const folder = workspace.getConfiguration("notoak").get("folder", "");
const env = (name: string) => process.env[name] ?? "";
const host = env("NOTOAK_TEST_HOST");
const DATE_NAME = /^\d{8}-\d{6}-\d{3}\.txt$/;

const checks: [string, () => Promise<void>][] = [
  [
    "8. a flat folder from 0.1 keeps its notes and loses only the old empty file",
    async () => {
      await until(
        "the empty file is removed",
        () => !existsSync(env("NOTOAK_TEST_EMPTY")),
      );
      const flat = JSON.parse(env("NOTOAK_TEST_FLAT")) as Record<
        string,
        string
      >;
      for (const [name, text] of Object.entries(flat)) {
        assert.equal(read(join(folder, name)), text, name);
      }
      assert.deepEqual(namesIn(folder), Object.keys(flat).sort());
    },
  ],
  [
    "1. a note two folders deep opens from its path and is saved by autosave",
    async () => {
      const path = join(folder, "Projects", "Garden", "Deep note.txt");
      mkdirSync(join(folder, "Projects", "Garden"), { recursive: true });
      writeFileSync(path, "Deep note\n\nfirst line\n");
      const editor = await open(path);
      await type(editor, new Position(2, 10), " and more");
      await saved(editor.document, "first line and more");
      assert.equal(read(path), "Deep note\n\nfirst line and more\n");
    },
  ],
  [
    "2. a new note is named after its title when its tab closes",
    async () => {
      const editor = await newNote("Groceries", "milk and eggs");
      const datePath = editor.document.uri.fsPath;
      assert.match(basename(datePath), DATE_NAME);
      await saved(editor.document, "milk and eggs");
      await close(editor.document);
      await until("the rename", () => !existsSync(datePath));
      assert.equal(
        read(join(folder, "Groceries.txt")),
        "Groceries\n\nmilk and eggs\n",
      );
      assert.equal(
        namesIn(folder).filter((name) => name.startsWith("Groceries")).length,
        1,
      );
    },
  ],
  [
    "3. a tab closed with unsaved typing is named after its saved title",
    async () => {
      // VS Code asks before it closes a tab with unsaved typing; the test copy answers Don't Save.
      const editor = await newNote("Half done", "saved part");
      const datePath = editor.document.uri.fsPath;
      await saved(editor.document, "saved part");
      await type(editor, new Position(0, 9), " and renamed");
      await close(editor.document);
      const named = join(folder, "Half done.txt");
      await until("the rename", () => existsSync(named));
      assert.equal(read(named), "Half done\n\nsaved part\n");
      assert.ok(!existsSync(datePath));
      assert.ok(!existsSync(join(folder, "Half done and renamed.txt")));
    },
  ],
  [
    "4. two new notes with one title, closed together, become two files",
    async () => {
      const first = await newNote("Same title", "first copy");
      const second = await newNote("Same title", "second copy");
      await saved(first.document, "first copy");
      await saved(second.document, "second copy");
      await commands.executeCommand("workbench.action.closeAllEditors");
      const one = join(folder, "Same title.txt");
      const two = join(folder, "Same title 2.txt");
      await until("both renames", () => existsSync(one) && existsSync(two));
      assert.deepEqual([read(one), read(two)].sort(), [
        "Same title\n\nfirst copy\n",
        "Same title\n\nsecond copy\n",
      ]);
      assert.ok(!existsSync(first.document.uri.fsPath));
      assert.ok(!existsSync(second.document.uri.fsPath));
    },
  ],
  [
    "5. Move to Folder…, Archive and Restore move the note's file",
    async () => {
      mkdirSync(join(folder, "Work"));
      const text = "Mover\n\ngoes places\n";
      const top = join(folder, "Mover.txt");
      const moved = join(folder, "Work", "Mover.txt");
      const archived = join(folder, "archive", "Work", "Mover.txt");
      writeFileSync(top, text);
      await answering(
        {
          showQuickPick: async (items: Promise<{ folder: string }[]>) =>
            (await items).find((item) => item.folder === "Work"),
        },
        () => commands.executeCommand("notoak.move", listed("Mover.txt", top)),
      );
      assert.equal(read(moved), text, "moved");
      assert.ok(!existsSync(top));
      await commands.executeCommand(
        "notoak.archive",
        listed("Work/Mover.txt", moved),
      );
      assert.equal(read(archived), text, "archived");
      assert.ok(!existsSync(moved));
      await commands.executeCommand(
        "notoak.restore",
        listed("Work/Mover.txt", archived),
      );
      assert.equal(read(moved), text, "restored");
      assert.ok(!existsSync(archived));
    },
  ],
  [
    "6. Remove Folder on a folder that holds a note changes nothing",
    async () => {
      const path = join(folder, "Keep", "Inside.txt");
      mkdirSync(join(folder, "Keep"));
      writeFileSync(path, "Inside\n\nstays\n");
      await commands.executeCommand("notoak.removeFolder", "Keep");
      assert.equal(read(path), "Inside\n\nstays\n");
      assert.deepEqual(namesIn(join(folder, "Keep")), ["Inside.txt"]);
    },
  ],
  [
    "7. a removed note's clean tab closes; a tab with unsaved typing stays",
    async () => {
      const clean = join(folder, "Gone clean.txt");
      const typed = join(folder, "Gone typed.txt");
      writeFileSync(clean, "Gone clean\n\nnothing typed\n");
      writeFileSync(typed, "Gone typed\n\ntyping\n");
      const cleanDocument = (await open(clean)).document;
      const editor = await open(typed);
      // Typing every 300 ms keeps autosave from saving, so the tab has unsaved typing throughout.
      let typing = true;
      const keepTyping = (async () => {
        while (typing && tabOf(editor.document)) {
          await editor.edit((edit) => edit.insert(new Position(2, 0), "x"));
          await sleep(300);
        }
      })();
      await sleep(500);
      unlinkSync(clean);
      unlinkSync(typed);
      try {
        await until(
          "the clean tab closes",
          () => tabOf(cleanDocument) === undefined,
        );
        await sleep(2000);
        assert.ok(
          tabOf(editor.document),
          "the tab with unsaved typing was closed",
        );
      } finally {
        typing = false;
        await keepTyping;
      }
    },
  ],
  [
    "9. sync: off makes nothing; on, a save reaches the repository by itself",
    async () => {
      // Checks 1 to 8 ran with sync off.
      assert.ok(!existsSync(join(folder, ".git")), "a .git folder appeared");
      assert.equal(commits(), 0);

      await answering(
        {
          showQuickPick: async (items: Promise<string[]>) =>
            (await items).find((item) => item.startsWith("Connect")),
          showInputBox: async () => env("NOTOAK_TEST_ADDRESS"),
          showWarningMessage: async (_text: string, ...buttons: string[]) =>
            buttons.includes("Continue") ? "Continue" : undefined,
        },
        () => commands.executeCommand("notoak.setUpSync"),
      );
      await until("the first run", () => commits() > 0, 30_000);
      const before = commits();

      const editor = await newNote("Synced note", "saved after setup");
      await saved(editor.document, "saved after setup");
      const name = basename(editor.document.uri.fsPath);
      await until(
        "a commit with the note",
        () => committed().includes(name),
        15_000,
      );
      assert.ok(commits() > before);

      await commands.executeCommand("notoak.turnOffSync");
      const after = commits();
      await type(editor, new Position(2, 17), ", then sync turned off");
      await saved(editor.document, "sync turned off");
      await sleep(8000);
      assert.equal(commits(), after, "a commit was made with sync off");
    },
  ],
];

export async function run(): Promise<void> {
  // Nothing is written unless Notoak uses the temporary notes folder that run.mjs made.
  assert.ok(folder !== "" && folder === env("NOTOAK_TEST_NOTES"), folder);
  await extensions.getExtension("mdadnanengg.notoak")?.activate();
  const failed: string[] = [];
  for (const [name, check] of checks) {
    try {
      await within(60_000, check());
      console.log(`ok   ${name}`);
    } catch (error) {
      failed.push(name);
      console.log(
        `FAIL ${name}\n${error instanceof Error ? error.stack : error}`,
      );
    }
    await commands.executeCommand("workbench.action.closeAllEditors");
  }
  if (failed.length > 0) {
    throw new Error(
      `${failed.length} of ${checks.length} editor checks failed`,
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

async function until(
  what: string,
  ok: () => boolean,
  ms = 10_000,
): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

function within(ms: number, check: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((_, fail) => {
    timer = setTimeout(() => fail(new Error(`no end after ${ms} ms`)), ms);
  });
  return Promise.race([check, late]).finally(() => clearTimeout(timer));
}

function read(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function namesIn(at: string): string[] {
  return readdirSync(at).sort();
}

async function open(path: string): Promise<TextEditor> {
  return window.showTextDocument(
    await workspace.openTextDocument(Uri.file(path)),
  );
}

async function type(
  editor: TextEditor,
  at: Position,
  text: string,
): Promise<void> {
  assert.ok(await editor.edit((edit) => edit.insert(at, text)));
}

// Notoak: New Note, then a title on line 1 and text on line 3, as a person types them.
async function newNote(title: string, text: string): Promise<TextEditor> {
  await commands.executeCommand("notoak.new");
  const editor = window.activeTextEditor;
  assert.ok(editor?.document.uri.scheme === "notoak", "no new note's tab");
  await type(editor, new Position(0, 0), title);
  await type(editor, new Position(2, 0), text);
  return editor;
}

async function saved(document: TextDocument, text: string): Promise<void> {
  await until(
    "autosave",
    () => !document.isDirty && !!read(document.uri.fsPath)?.includes(text),
  );
}

function tabOf(document: TextDocument) {
  return window.tabGroups.all
    .flatMap((group) => group.tabs)
    .find(
      ({ input }) =>
        input instanceof TabInputText &&
        input.uri.toString() === document.uri.toString(),
    );
}

async function close(document: TextDocument): Promise<void> {
  const tab = tabOf(document);
  assert.ok(tab, "no tab");
  await window.tabGroups.close(tab);
}

// A note as a row of the Notes or Archived Notes list gives it to a command.
function listed(id: string, path: string) {
  const at = id.lastIndexOf("/");
  const parent = at < 0 ? "" : id.slice(0, at);
  return { id, path, folder: parent, shownTitle: "", title: "", text: "" };
}

// Gives the extension these answers in place of its quick picks, input boxes and messages while
// `run` runs. The checks and the extension load from one folder, so they share one `window`.
async function answering(
  answers: Record<string, unknown>,
  run: () => PromiseLike<unknown>,
) {
  const shared = window as unknown as Record<string, unknown>;
  const before = Object.fromEntries(
    Object.keys(answers).map((key) => [key, shared[key]]),
  );
  Object.assign(shared, answers);
  try {
    await run();
  } finally {
    Object.assign(shared, before);
  }
}

function git(...args: string[]): string {
  return execFileSync("git", ["--git-dir", host, ...args], {
    encoding: "utf8",
  }).trim();
}

function commits(): number {
  return Number(git("rev-list", "--all", "--count"));
}

function committed(): string {
  return git("log", "--all", "--name-only", "--format=");
}
