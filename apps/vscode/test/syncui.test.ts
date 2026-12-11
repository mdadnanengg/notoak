// Sync as a person sees it, with the engine and every process replaced by fakes: nothing is loaded or
// started before Set Up Sync, the timing on a fake clock, and each message shown once.
// docs/16-sync-in-vscode.md, "Testing".

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { createSync, type Ui } from "../src/syncui";

interface Call {
  first: boolean;
  visibility?: string;
  apply?: boolean;
}

const fake = vi.hoisted(() => {
  const state = {
    loaded: new Set<string>(),
    started: [] as string[],
    calls: [] as Call[],
    next: [] as object[],
    hold: undefined as Promise<void> | undefined,
    gh: { code: 0, out: "PRIVATE\n" },
  };
  const run = (first: boolean) => async (_folder: string, options: object) => {
    state.calls.push({ first, ...options });
    await state.hold;
    return state.next.shift() ?? { state: "synced", twoVersions: [] };
  };
  return { state, run: run(false), firstRun: run(true) };
});

vi.mock("../src/sync/run", () => {
  fake.state.loaded.add("run");
  return { run: fake.run, firstRun: fake.firstRun };
});
vi.mock("../src/sync/setup", () => {
  fake.state.loaded.add("setup");
  return { init: async () => undefined, attach: async () => undefined };
});
vi.mock("../src/sync/git", () => {
  fake.state.loaded.add("git");
  return {
    checkGit: async () => undefined,
    runGit: async () => ({ code: 128, out: "", err: "" }),
    addressOk: (address: string) => address.startsWith("https://"),
    redact: (text: string) => text,
  };
});
vi.mock("node:child_process", () => ({
  execFile: (
    file: string,
    args: string[],
    _options: unknown,
    done: (error: unknown, out: string, err: string) => void,
  ) => {
    fake.state.started.push([file, ...args].join(" "));
    const { code, out } = fake.state.gh;
    const error = code ? Object.assign(new Error("gh failed"), { code }) : null;
    const created =
      args[1] === "create" ? `https://github.com/me/${args.at(-1)}\n` : "";
    // Not a timer: the clock is fake.
    void Promise.resolve().then(() =>
      done(error, args[1] === "view" ? out : created, ""),
    );
    return {};
  },
}));

const ADDRESS = "https://example.invalid/notes.git";
const GITHUB = "https://github.com/me/notes.git";
const PAUSE = /^Sync is paused|^Sync needs Git/;
const notesFolder = mkdtempSync(join(tmpdir(), "notoak-ui-"));

afterAll(() => rmSync(notesFolder, { recursive: true, force: true }));

function fakeUi(...answers: string[]) {
  const ui = {
    shown: [] as string[],
    status: [] as (string | undefined)[],
    asked: [] as string[],
    answers,
  };
  const answer = async () => ui.answers.shift();
  const parts: Ui = {
    status: (text) => void ui.status.push(text),
    message: async (_kind, text, ...buttons) => {
      ui.shown.push(text);
      return buttons.length > 0 ? ui.answers.shift() : undefined;
    },
    pick: answer,
    ask: async (placeholder) => {
      ui.asked.push(placeholder);
      return ui.answers.shift();
    },
  };
  return { ui, parts };
}

function store() {
  const kept = new Map<string, unknown>();
  return {
    get: (key: string) => kept.get(key),
    update: async (key: string, value: unknown) => void kept.set(key, value),
  };
}

// Sync set up against a fake engine, its first run finished.
async function setUpSync(...answers: string[]) {
  const { ui, parts } = fakeUi(
    ...(answers.length > 0
      ? answers
      : ["Connect a repository by its address", ADDRESS, "Continue"]),
  );
  const sync = createSync(
    parts,
    store(),
    () => notesFolder,
    () => "Desk",
  );
  await sync.setUp();
  await vi.advanceTimersByTimeAsync(0);
  return { sync, ui };
}

beforeEach(() => {
  vi.useFakeTimers();
  fake.state.started.length = 0;
  fake.state.calls.length = 0;
  fake.state.next.length = 0;
  fake.state.hold = undefined;
  fake.state.gh = { code: 0, out: "PRIVATE\n" };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sync off means off", () => {
  // Must run first: the engine modules, once loaded, stay loaded.
  test("nothing is loaded or started before Set Up Sync, nor after Turn Off Sync", async () => {
    const { ui, parts } = fakeUi("Sync Now");
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    sync.start();
    sync.soon();
    await sync.now();
    await sync.menu();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fake.state.loaded).toEqual(new Set());
    expect(fake.state.started).toEqual([]);
    expect(fake.state.calls).toEqual([]);
    expect(ui.status.every((text) => text === undefined)).toBe(true);

    const on = await setUpSync();
    expect(fake.state.calls).toHaveLength(1);
    await on.sync.turnOff();
    expect(on.ui.shown.at(-1)).toBe(
      "Sync is off. Your notes and the repository are unchanged.",
    );
    expect(on.ui.status.at(-1)).toBeUndefined();
    const started = [...fake.state.started];
    on.sync.soon();
    await on.sync.now();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(fake.state.calls).toHaveLength(1);
    expect(fake.state.started).toEqual(started);
  });
});

describe("timing", () => {
  test("one save causes one run after 5 seconds", async () => {
    const { sync } = await setUpSync();
    fake.state.calls.length = 0;
    sync.soon();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fake.state.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.state.calls).toHaveLength(1);
    sync.dispose();
  });

  test("several saves in a row cause one run", async () => {
    const { sync } = await setUpSync();
    fake.state.calls.length = 0;
    for (let n = 0; n < 4; n += 1) {
      sync.soon();
      await vi.advanceTimersByTimeAsync(1_000);
    }
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fake.state.calls).toHaveLength(1);
    sync.dispose();
  });

  test("a trigger during a run causes exactly one more", async () => {
    const { sync } = await setUpSync();
    fake.state.calls.length = 0;
    let release = () => {};
    fake.state.hold = new Promise((done) => (release = done));
    void sync.now();
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.running()).toBeDefined();
    void sync.now();
    sync.soon();
    await vi.advanceTimersByTimeAsync(5_000);
    void sync.now();
    fake.state.hold = undefined;
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state.calls).toHaveLength(2);
    expect(sync.running()).toBeUndefined();
    sync.dispose();
  });

  test("a run every 5 minutes, and the first run goes on until it ends synced", async () => {
    fake.state.next.push({ state: "offline", twoVersions: [] });
    const { sync, ui } = await setUpSync();
    expect(ui.status.at(-1)).toBe("Notoak: offline");
    expect(ui.shown).not.toContain(
      `Sync is on. Your notes sync with ${ADDRESS}.`,
    );
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.state.calls.map((call) => call.first)).toEqual([true, true]);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    expect(ui.shown).toContain(`Sync is on. Your notes sync with ${ADDRESS}.`);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.state.calls.map((call) => call.first)).toEqual([
      true,
      true,
      false,
    ]);
    sync.dispose();
  });
});

describe("pauses", () => {
  const reasons: [string, string, string][] = [
    [
      "no-git",
      "Git 2.38 or later is needed.",
      "Sync needs Git 2.38 or later on this computer. Your notes still work without it.",
    ],
    [
      "sign-in",
      "Authentication failed",
      "Sync is paused: Git could not sign in to example.invalid. Sign in with Git in a terminal, then run Notoak: Sync Now.",
    ],
    [
      "public",
      "The repository is public.",
      "Sync is paused: the repository is public, so anyone could read your notes. Make it private, then run Notoak: Sync Now.",
    ],
    [
      "many-removed",
      "The other side removes 25 of 30 notes.",
      "Sync is paused: another computer removed 25 notes.",
    ],
    [
      "not-notoak",
      "A merge, rebase or cherry-pick is in progress.",
      "Sync is paused: the notes folder is in the middle of a Git operation started outside Notoak. Finish it, then run Notoak: Sync Now.",
    ],
    [
      "rewritten",
      "The repository's history was rewritten.",
      "Sync is paused: the repository's history was rewritten. Notoak changed nothing.",
    ],
    [
      "missing",
      "Repository not found",
      `Sync is paused: the repository at ${ADDRESS} was not found.`,
    ],
    ["other", "fatal: something new", "Sync is paused: fatal: something new"],
  ];

  test.each(reasons)(
    "%s shows its message once across three triggers, and paused until solved",
    async (reason, message, text) => {
      const { sync, ui } = await setUpSync();
      const paused = { state: "paused", twoVersions: [], reason, message };
      fake.state.next.push(paused, paused, paused, paused);
      for (let n = 0; n < 3; n += 1) {
        await sync.now();
        expect(ui.status.at(-1)).toBe("Notoak: sync paused");
      }
      expect(ui.shown.filter((shown) => PAUSE.test(shown))).toEqual([text]);
      // Sync Now tries again, and shows the message again while the pause stays.
      await sync.syncNow();
      expect(ui.shown.filter((shown) => PAUSE.test(shown))).toEqual([
        text,
        text,
      ]);
      await sync.now();
      expect(ui.status.at(-1)).toBe("Notoak: synced");
      sync.dispose();
    },
  );

  test("many notes removed: Apply runs once more with the removal allowed, Keep stays paused", async () => {
    const { sync, ui } = await setUpSync();
    const paused = {
      state: "paused",
      twoVersions: [],
      reason: "many-removed",
      message: "The other side removes 25 of 30 notes.",
    };
    ui.answers.push("Keep");
    fake.state.next.push(paused);
    await sync.now();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state.calls.at(-1)?.apply).toBe(false);
    expect(fake.state.calls).toHaveLength(2);

    ui.answers.push("Apply");
    fake.state.next.push(paused);
    await sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state.calls).toHaveLength(4);
    expect(fake.state.calls.at(-1)?.apply).toBe(true);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    sync.dispose();
  });

  test("offline is not an error: no message, and the next trigger tries again", async () => {
    const { sync, ui } = await setUpSync();
    const before = ui.shown.length;
    fake.state.next.push({ state: "offline", twoVersions: [] });
    await sync.now();
    expect(ui.status.at(-1)).toBe("Notoak: offline");
    await sync.now();
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    expect(ui.shown).toHaveLength(before);
    sync.dispose();
  });
});

test("two versions kept: one message naming the note and the other computer", async () => {
  writeFileSync(join(notesFolder, "plan.txt"), "Plan\n\nfirst line\n");
  const { sync, ui } = await setUpSync();
  fake.state.next.push({
    state: "synced",
    twoVersions: [{ note: "plan.txt", copy: "plan (from Laptop).txt" }],
  });
  await sync.now();
  await sync.now();
  expect(ui.shown.filter((shown) => shown.startsWith("Two versions"))).toEqual([
    "Two versions of “Plan” were kept. The other one is from Laptop.",
  ]);
  sync.dispose();
});

describe("public or private", () => {
  test("a public repository stops setup; once it is private, Sync Now sets sync up without asking", async () => {
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    const { sync, ui } = await setUpSync(
      "Connect a repository by its address",
      GITHUB,
    );
    expect(ui.shown).toEqual([
      "Sync is paused: the repository is public, so anyone could read your notes. Make it private, then run Notoak: Sync Now.",
    ]);
    expect(fake.state.calls).toEqual([]);
    expect(fake.state.started).toContain(
      "gh repo view --json visibility --jq .visibility -- github.com/me/notes",
    );

    fake.state.gh = { code: 0, out: "PRIVATE\n" };
    await sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.asked).toEqual(["Repository address"]);
    expect(fake.state.calls).toEqual([
      { first: true, visibility: "private", apply: false, device: "Desk" },
    ]);
    sync.dispose();
  });

  test("checked at most once an hour; made public later, the next run is told so", async () => {
    const { sync } = await setUpSync(
      "Connect a repository by its address",
      GITHUB,
    );
    const views = () =>
      fake.state.started.filter((line) => line.startsWith("gh repo view"));
    expect(views()).toHaveLength(1);
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    await vi.advanceTimersByTimeAsync(55 * 60_000);
    expect(views()).toHaveLength(1);
    expect(fake.state.calls.at(-1)?.visibility).toBe("private");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(views()).toHaveLength(2);
    expect(fake.state.calls.at(-1)?.visibility).toBe("public");
    sync.dispose();
  });

  test.each([
    ["another host", ADDRESS, { code: 0, out: "PRIVATE\n" }],
    ["gh missing or not signed in", GITHUB, { code: 1, out: "" }],
    ["any other answer", GITHUB, { code: 0, out: "INTERNAL\n" }],
  ])(
    "%s cannot be checked: a warning at setup, never counted as private",
    async (_case, address, answer) => {
      fake.state.gh = answer;
      const { sync, ui } = await setUpSync(
        "Connect a repository by its address",
        address,
        "Cancel",
      );
      expect(ui.shown).toEqual([
        "Notoak cannot check whether this repository is private. Your notes will be uploaded to it.",
      ]);
      expect(fake.state.calls).toEqual([]);
      sync.dispose();
    },
  );
});

describe("create", () => {
  test("makes a private repository with gh, and sync is on afterwards", async () => {
    const { sync, ui } = await setUpSync(
      "Create a private GitHub repository",
      "my-notes",
    );
    const create = fake.state.started.find((line) =>
      line.startsWith("gh repo create"),
    );
    expect(create).toBe("gh repo create --private -- my-notes");
    expect(fake.state.started.join("\n")).not.toMatch(/--public|--internal/);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    expect(ui.shown).toContain(
      "Sync is on. Your notes sync with https://github.com/me/my-notes.",
    );
    sync.dispose();
  });

  test("without gh, it says so and offers Connect", async () => {
    fake.state.gh = { code: 1, out: "" };
    const { sync, ui } = await setUpSync(
      "Create a private GitHub repository",
      "Connect a repository by its address",
      ADDRESS,
      "Continue",
    );
    expect(ui.shown[0]).toBe(
      "Creating a repository needs the GitHub CLI (gh), signed in. You can connect a repository by its address instead.",
    );
    expect(fake.state.started.some((line) => line.includes("create"))).toBe(
      false,
    );
    expect(fake.state.calls).toHaveLength(1);
    sync.dispose();
  });
});

test.each([
  ["C:\\Users\\me\\OneDrive - Home\\Notoak", true],
  ["/Users/me/Library/CloudStorage/Dropbox/Notoak", true],
  ["G:\\My Drive\\Notoak", true],
  ["/Users/me/Notoak", false],
])(
  "a cloud-drive folder warns before anything is asked: %s",
  async (path, warns) => {
    const { ui, parts } = fakeUi("Cancel");
    await createSync(
      parts,
      store(),
      () => path,
      () => "Desk",
    ).setUp();
    const warning =
      "The notes folder looks like it is inside a cloud-drive folder. Two sync tools on one folder can damage it.";
    expect(ui.shown.includes(warning)).toBe(warns);
    if (warns) expect(ui.asked).toEqual([]);
  },
);
