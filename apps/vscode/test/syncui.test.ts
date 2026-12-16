// Sync as a person sees it, with the engine and every process replaced by fakes: nothing is loaded or
// started before Set Up Sync, the timing on a fake clock, and each message shown once.
// docs/16-sync-in-vscode.md, "Testing".

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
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

import { closeIfGone, createSync, type Ui } from "../src/syncui";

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
    holdGh: undefined as Promise<void> | undefined,
    holdInit: undefined as Promise<void> | undefined,
    attached: [] as string[],
    refuse: undefined as { reason: string; message: string } | undefined,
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
  return {
    init: async () => {
      fake.state.started.push("git init");
      await fake.state.holdInit;
    },
    attach: async (_folder: string, address: string) => {
      fake.state.attached.push(address);
      return fake.state.refuse;
    },
  };
});
vi.mock("../src/sync/git", async (original) => {
  fake.state.loaded.add("git");
  return {
    ...(await original<typeof import("../src/sync/git")>()),
    checkGit: async () => undefined,
    runGit: async () => ({ code: 128, out: "", err: "" }),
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
    void Promise.resolve(fake.state.holdGh).then(() =>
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
    refused: [] as string[],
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
    // Like the editor's input box: a refused text is not accepted, and the box stays open.
    ask: async (placeholder, _value, check) => {
      ui.asked.push(placeholder);
      for (;;) {
        const typed = ui.answers.shift();
        const why = typed === undefined ? undefined : check?.(typed);
        if (why === undefined) return typed;
        ui.refused.push(why);
      }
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

// Leaves the "cannot check" question open until `answer` is called.
function holdQuestion(parts: Ui) {
  const question: { answer?: (button: string) => void } = {};
  const { message } = parts;
  parts.message = (kind, text, ...buttons) =>
    text.startsWith("Notoak cannot check")
      ? new Promise((done) => (question.answer = done))
      : message(kind, text, ...buttons);
  return question;
}

// Makes every gh call started from now on wait until the function given back is called.
function holdGh() {
  let release = () => {};
  fake.state.holdGh = new Promise((done) => (release = done));
  return release;
}

const views = () =>
  fake.state.started.filter((line) => line.startsWith("gh repo view"));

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
  fake.state.holdGh = undefined;
  fake.state.holdInit = undefined;
  fake.state.attached.length = 0;
  fake.state.refuse = undefined;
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

// Each window has its own createSync; the kept state is shared, as the editor's global state is.
describe("two windows on one notes folder", () => {
  const OFF = "Sync is off. Your notes and the repository are unchanged.";
  const window = (kept: ReturnType<typeof store>, ...answers: string[]) => {
    const { ui, parts } = fakeUi(...answers);
    return {
      ui,
      sync: createSync(
        parts,
        kept,
        () => notesFolder,
        () => "Desk",
      ),
    };
  };
  const setUpIn = async (kept: ReturnType<typeof store>) => {
    const one = window(
      kept,
      "Connect a repository by its address",
      ADDRESS,
      "Continue",
    );
    await one.sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    return one;
  };

  test("Turn Off Sync in one stops the other from its next trigger on", async () => {
    const kept = store();
    const a = await setUpIn(kept);
    const b = window(kept);
    b.sync.start();
    await vi.advanceTimersByTimeAsync(0);
    await a.sync.turnOff();
    fake.state.calls.length = 0;
    const started = [...fake.state.started];
    b.sync.soon();
    await b.sync.now();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(fake.state.calls).toEqual([]);
    expect(fake.state.started).toEqual(started);
    expect(b.ui.status.at(-1)).toBeUndefined();
    b.sync.dispose();
  });

  test("Turn Off Sync works in a window opened before sync was set up in the other", async () => {
    const kept = store();
    const b = window(kept);
    b.sync.start();
    const a = await setUpIn(kept);
    await b.sync.turnOff();
    expect(b.ui.shown.at(-1)).toBe(OFF);
    expect(kept.get(`sync:${notesFolder}`)).toMatchObject({ on: false });
    fake.state.calls.length = 0;
    await a.sync.now();
    expect(fake.state.calls).toEqual([]);
    a.sync.dispose();
  });

  test("a window opened before sync was set up in the other syncs from its next focus on", async () => {
    const kept = store();
    const b = window(kept);
    b.sync.start();
    const a = await setUpIn(kept);
    a.sync.dispose();
    fake.state.calls.length = 0;
    await b.sync.now();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state.calls).toHaveLength(1);
    expect(b.ui.status.at(-1)).toBe("Notoak: synced");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fake.state.calls).toHaveLength(2);
    b.sync.dispose();
  });

  test("an Apply answered after the window closed starts nothing", async () => {
    let answer: (button: string) => void = () => {};
    const { parts } = fakeUi(
      "Connect a repository by its address",
      ADDRESS,
      "Continue",
    );
    const { message } = parts;
    parts.message = (kind, text, ...buttons) =>
      buttons.includes("Apply")
        ? new Promise((done) => (answer = done))
        : message(kind, text, ...buttons);
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    fake.state.next.push({
      state: "paused",
      twoVersions: [],
      reason: "many-removed",
      message: "The other side removes 25 of 30 notes.",
    });
    await sync.now();
    sync.dispose();
    fake.state.calls.length = 0;
    answer("Apply");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fake.state.calls).toEqual([]);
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
      "Git 2.39 or later is needed.",
      "Sync needs Git 2.39 or later on this computer. Your notes still work without it.",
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

  test("many notes removed: Apply is kept for the next run when another window's run made this one busy", async () => {
    const { sync, ui } = await setUpSync();
    ui.answers.push("Apply");
    fake.state.next.push(
      {
        state: "paused",
        twoVersions: [],
        reason: "many-removed",
        message: "The other side removes 25 of 30 notes.",
      },
      { state: "busy", twoVersions: [] },
    );
    await sync.now();
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.state.calls.at(-1)?.apply).toBe(true);
    await sync.now();
    expect(fake.state.calls.at(-1)?.apply).toBe(true);
    sync.dispose();
  });
});

test("another window's run on the notes folder holds saves and renames until its lock is gone", async () => {
  const { sync } = await setUpSync();
  const lock = join(notesFolder, ".git", "notoak.lock");
  mkdirSync(join(notesFolder, ".git"), { recursive: true });
  writeFileSync(lock, "1");
  try {
    const running = sync.running();
    expect(running).toBeDefined();
    let ended = false;
    void running!.then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toBe(false);
    rmSync(lock);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toBe(true);
    // A lock left by a run that was stopped, older than two minutes, holds nothing.
    writeFileSync(lock, "1");
    const old = (Date.now() - 3 * 60_000) / 1000;
    utimesSync(lock, old, old);
    expect(sync.running()).toBeUndefined();
  } finally {
    rmSync(join(notesFolder, ".git"), { recursive: true, force: true });
    sync.dispose();
  }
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

// The second version is written before the upload, so a run that stops there has kept it too.
test.each([
  ["paused", { reason: "sign-in", message: "Authentication failed" }],
  ["offline", {}],
])(
  "two versions kept by a run that ended %s: the message is shown once",
  async (state, rest) => {
    writeFileSync(join(notesFolder, "plan.txt"), "Plan\n\nfirst line\n");
    const { sync, ui } = await setUpSync();
    fake.state.next.push({
      state,
      twoVersions: [{ note: "plan.txt", copy: "plan (from Laptop).txt" }],
      ...rest,
    });
    await sync.now();
    await sync.now();
    expect(
      ui.shown.filter((shown) => shown.startsWith("Two versions")),
    ).toEqual([
      "Two versions of “Plan” were kept. The other one is from Laptop.",
    ]);
    sync.dispose();
  },
);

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

  // A repository found public an hour after setup, so sync is on and paused.
  async function foundPublic() {
    const made = await setUpSync("Connect a repository by its address", GITHUB);
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fake.state.calls.at(-1)?.visibility).toBe("public");
    fake.state.calls.length = 0;
    return made;
  }
  const told = () => fake.state.calls.map((call) => call.visibility);

  test("found public, a check that fails does not end the pause; a private answer does", async () => {
    const { sync } = await foundPublic();
    fake.state.gh = { code: 1, out: "" };
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    await sync.syncNow();
    await sync.now();
    expect(told().length).toBeGreaterThan(20);
    expect(new Set(told())).toEqual(new Set(["public"]));

    fake.state.gh = { code: 0, out: "PRIVATE\n" };
    await sync.syncNow();
    expect(told().at(-1)).toBe("private");
    sync.dispose();
  });

  test("found public, then turned off: a check that fails does not let setup go on", async () => {
    const { sync, ui } = await foundPublic();
    await sync.turnOff();
    fake.state.gh = { code: 1, out: "" };
    ui.answers.push("Continue");
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.shown.at(-1)).toMatch(/the repository is public/);
    expect(told()).toEqual([]);
    sync.dispose();
  });

  test("Continue on a question left open by an earlier setup does not end a pause found after it", async () => {
    const { ui, parts } = fakeUi(
      "Connect a repository by its address",
      GITHUB,
      "Connect a repository by its address",
      GITHUB,
    );
    const question = holdQuestion(parts);
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    fake.state.gh = { code: 1, out: "" };
    const first = sync.setUp();
    await vi.waitFor(() => expect(question.answer).toBeDefined());
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    await sync.setUp();
    expect(ui.shown.at(-1)).toMatch(/the repository is public/);
    question.answer?.("Continue");
    await first;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(told()).toEqual([]);
    sync.dispose();
  });

  test("a public answer is kept when the notes folder changes during the check", async () => {
    let path = notesFolder;
    const { parts } = fakeUi("Connect a repository by its address", GITHUB);
    const sync = createSync(
      parts,
      store(),
      () => path,
      () => "Desk",
    );
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    expect(told()).toEqual(["private"]);

    const release = holdGh();
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    const run = sync.syncNow();
    await vi.waitFor(() => expect(views()).toHaveLength(2));
    path = join(notesFolder, "other");
    sync.start();
    release();
    await run;
    expect(told()).toEqual(["private"]);

    fake.state.gh = { code: 1, out: "" };
    path = notesFolder;
    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(told()).toEqual(["private", "public"]);
    sync.dispose();
  });

  test("a run's public answer that arrives while setup asks its question stops that setup", async () => {
    const { ui, parts } = fakeUi("Connect a repository by its address", GITHUB);
    const question = holdQuestion(parts);
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);

    const release = holdGh();
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    void sync.syncNow();
    await vi.waitFor(() => expect(views()).toHaveLength(2));
    const off = sync.turnOff();
    await vi.advanceTimersByTimeAsync(0);
    fake.state.holdGh = undefined;
    fake.state.gh = { code: 1, out: "" };
    const again = sync.syncNow();
    await vi.waitFor(() => expect(question.answer).toBeDefined());
    release();
    await off;
    question.answer?.("Continue");
    await again;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(told()).toEqual(["private"]);
    expect(ui.shown.at(-1)).toMatch(/the repository is public/);
    sync.dispose();
  });

  test("a first setup's public answer is kept when the notes folder changes during the check, and turns nothing on", async () => {
    let path = notesFolder;
    const { ui, parts } = fakeUi("Connect a repository by its address", GITHUB);
    const sync = createSync(
      parts,
      store(),
      () => path,
      () => "Desk",
    );
    const release = holdGh();
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    const first = sync.setUp();
    await vi.waitFor(() => expect(views()).toHaveLength(1));
    path = join(notesFolder, "other");
    sync.start();
    release();
    await first;
    path = notesFolder;
    const started = [...fake.state.started];
    sync.start();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    expect(fake.state.started).toEqual(started);
    expect(told()).toEqual([]);

    fake.state.gh = { code: 1, out: "" };
    ui.answers.push("Connect a repository by its address", GITHUB, "Continue");
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    expect(told()).toEqual([]);
    expect(ui.shown.at(-1)).toMatch(/the repository is public/);
    sync.dispose();
  });

  test("a first setup's public answer stops a second setup for the same address", async () => {
    const { ui, parts } = fakeUi(
      "Connect a repository by its address",
      GITHUB,
      "Connect a repository by its address",
      GITHUB,
    );
    const question = holdQuestion(parts);
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    const release = holdGh();
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    const first = sync.setUp();
    await vi.waitFor(() => expect(views()).toHaveLength(1));
    fake.state.holdGh = undefined;
    fake.state.gh = { code: 1, out: "" };
    const second = sync.setUp();
    await vi.waitFor(() => expect(question.answer).toBeDefined());
    release();
    await first;
    question.answer?.("Continue");
    await second;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(told()).toEqual([]);
    expect(ui.shown.at(-1)).toMatch(/the repository is public/);
    sync.dispose();
  });

  test("an earlier setup's public answer does not replace the address sync was turned on with", async () => {
    const { ui, parts } = fakeUi(
      "Connect a repository by its address",
      GITHUB,
      "Connect a repository by its address",
      ADDRESS,
      "Continue",
    );
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    const release = holdGh();
    fake.state.gh = { code: 0, out: "PUBLIC\n" };
    const first = sync.setUp();
    await vi.waitFor(() => expect(views()).toHaveLength(1));
    await sync.setUp();
    release();
    await first;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(told()).toEqual(["unknown", "unknown"]);
    await sync.setUp();
    expect(ui.shown.at(-1)).toBe(
      `Sync is on. Your notes sync with ${ADDRESS}.`,
    );
    sync.dispose();
  });

  test("after a private answer, a check that fails does not pause sync", async () => {
    const { sync } = await setUpSync(
      "Connect a repository by its address",
      GITHUB,
    );
    fake.state.gh = { code: 1, out: "" };
    await sync.syncNow();
    expect(told()).toEqual(["private", "unknown"]);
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

test("an https:// address with a name or token in it is refused: nothing is kept or started", async () => {
  const { ui, parts } = fakeUi(
    "Connect a repository by its address",
    "https://made-up-token@github.com/me/notes.git",
    "https://me@github.com/me/notes.git",
    "http://github.com/me/notes.git",
  );
  const kept = store();
  const update = vi.spyOn(kept, "update");
  await createSync(
    parts,
    kept,
    () => notesFolder,
    () => "Desk",
  ).setUp();
  const userPart =
    "Remove the name or token before the @ from the address, and sign in with Git instead. Notoak does not store sign-in details.";
  expect(ui.refused).toEqual([
    userPart,
    userPart,
    "That is not a repository address Notoak can use.",
  ]);
  expect(update).not.toHaveBeenCalled();
  expect(fake.state.started).toEqual([]);
  expect(fake.state.calls).toEqual([]);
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

  test("a second setup that is cancelled does not stop the first", async () => {
    const { ui, parts } = fakeUi("Create a private GitHub repository");
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    const release = holdGh();
    const first = sync.setUp();
    await vi.waitFor(() => expect(fake.state.started).toHaveLength(1));
    await sync.setUp();
    ui.answers.push("my-notes");
    release();
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    expect(fake.state.calls).toHaveLength(1);
    sync.dispose();
  });

  test("two overlapping setups with different addresses: git gets the address Notoak keeps, and the replaced one does not attach", async () => {
    const OTHER = "https://example.invalid/other.git";
    const kept = store();
    const { ui, parts } = fakeUi(
      "Connect a repository by its address",
      ADDRESS,
      "Connect a repository by its address",
      OTHER,
      "Continue",
    );
    const sync = createSync(
      parts,
      kept,
      () => notesFolder,
      () => "Desk",
    );
    let release = () => {};
    fake.state.holdInit = new Promise((done) => (release = done));
    const first = sync.setUp();
    await vi.waitFor(() => expect(fake.state.started).toContain("git init"));
    fake.state.holdInit = undefined;
    const second = sync.setUp();
    await vi.waitFor(() => expect(ui.asked).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(0);
    release();
    await first;
    await second;
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
    expect(kept.get(`sync:${notesFolder}`)).toMatchObject({ address: OTHER });
    expect(fake.state.attached).toEqual([OTHER]);
    sync.dispose();
  });

  test("a setup refused by attach shows its message, and a later setup still works", async () => {
    const { ui, parts } = fakeUi(
      "Connect a repository by its address",
      ADDRESS,
      "Connect a repository by its address",
      ADDRESS,
      "Continue",
    );
    const sync = createSync(
      parts,
      store(),
      () => notesFolder,
      () => "Desk",
    );
    fake.state.refuse = { reason: "other", message: "git said no" };
    await sync.setUp();
    expect(ui.shown.at(-1)).toBe("git said no");
    fake.state.refuse = undefined;
    await sync.setUp();
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.status.at(-1)).toBe("Notoak: synced");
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

// Inside the tests' own folder: Set Up Sync makes a notes folder that is not there yet.
test.each([
  ["OneDrive - Home/Notoak", true],
  ["Library/CloudStorage/Dropbox/Notoak", true],
  ["My Drive/Notoak", true],
  ["me/Notoak", false],
])(
  "a cloud-drive folder warns before anything is asked: %s",
  async (inside, warns) => {
    const { ui, parts } = fakeUi("Cancel");
    await createSync(
      parts,
      store(),
      () => join(notesFolder, inside),
      () => "Desk",
    ).setUp();
    const warning =
      "The notes folder looks like it is inside a cloud-drive folder. Two sync tools on one folder can damage it.";
    expect(ui.shown.includes(warning)).toBe(warns);
    if (warns) expect(ui.asked).toEqual([]);
  },
);

describe("a tab on a note that a run removed", () => {
  const note = join(notesFolder, "20261214-101500-000.txt");
  // An open document of a note, as the editor gives it.
  const document = (path: string, text: string, isDirty = false) => ({
    uri: { fsPath: path },
    isDirty,
    getText: () => text,
  });
  const open =
    (text: string, isDirty = false) =>
    () => [document(note, text, isDirty)];
  // The tabs closed, out of tabs on these paths.
  const closing = (closed: string[], ...tabs: string[]) => {
    return async (isClosed: (path: string) => boolean) =>
      void closed.push(...tabs.filter(isClosed));
  };

  test("is closed once the run has ended and the file is still gone", async () => {
    writeFileSync(note, "Shopping\n");
    let end = () => {};
    const run = new Promise<void>((done) => (end = done));
    const closed: string[] = [];
    rmSync(note);
    const done = closeIfGone(
      note,
      run,
      open("Shopping\n"),
      closing(closed, note),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(closed).toEqual([]);
    end();
    await done;
    expect(closed).toEqual([note]);
  });

  test("is left when the run made the file again, when the tab holds unsaved typing, or when the note has no text", async () => {
    const closed: string[] = [];
    const close = closing(closed, note);
    let end = () => {};
    const run = new Promise<void>((done) => (end = done));
    const done = closeIfGone(note, run, open("Shopping\n"), close);
    writeFileSync(note, "Shopping\n");
    end();
    await done;
    rmSync(note);
    await closeIfGone(note, undefined, open("Shopping\nmilk", true), close);
    // Emptied and saved by hand: its empty file is removed a minute later.
    await closeIfGone(note, undefined, open(""), close);
    expect(closed).toEqual([]);
  });

  // The editor reports only the folder when a run removes a folder with the notes in it.
  test("in a folder the run removed is closed by the same rule as a single file", async () => {
    const work = join(notesFolder, "work");
    const clean = join(work, "plan.txt");
    const unopened = join(work, "deep", "calls.txt");
    const typed = join(work, "typed.txt");
    const empty = join(work, "empty.txt");
    const beside = join(notesFolder, "workday", "gone.txt");
    mkdirSync(join(work, "deep"), { recursive: true });
    for (const path of [clean, unopened, typed, empty]) {
      writeFileSync(path, "Note\n");
    }
    rmSync(work, { recursive: true });
    const closed: string[] = [];
    await closeIfGone(
      work,
      undefined,
      () => [
        document(clean, "Plan\n"),
        document(typed, "Typed\nmore", true),
        document(empty, ""),
        document(beside, "Workday\n"),
      ],
      closing(closed, clean, unopened, typed, empty, beside, notesFolder),
    );
    expect(closed).toEqual([clean, unopened]);
  });
});
