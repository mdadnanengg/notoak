// Sync as a person sees it (docs/16-sync-in-vscode.md): setup, timing, the status bar text and the
// messages. Nothing here imports vscode, so it is tested without it: the editor's side is the `Ui`
// given in. The engine in ./sync is loaded, and git or gh started, only from Set Up Sync on, and
// only while sync is on.

import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

import { isNote, parse, shownTitle } from "./format";
import type { Options, Result } from "./sync/run";

type Visibility = NonNullable<Options["visibility"]>;
type Engine = Awaited<ReturnType<typeof load>>;

export interface Ui {
  /** The status bar item's text; undefined hides the item. */
  status(text: string | undefined): void;
  message(
    kind: "info" | "warning" | "error",
    text: string,
    ...buttons: string[]
  ): PromiseLike<string | undefined>;
  pick(items: string[]): PromiseLike<string | undefined>;
  ask(
    placeholder: string,
    value?: string,
    check?: (typed: string) => string | undefined,
  ): PromiseLike<string | undefined>;
}

/** The extension's own storage on this computer (VS Code's global state). */
export interface Store {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

// Kept per notes folder: whether sync is on, the address once setup has one, whether the first run
// still has to finish, and the last visibility answer with when it was found.
interface Saved {
  on: boolean;
  address?: string;
  first?: boolean;
  checked?: number;
  visibility?: Visibility;
}

const AFTER_SAVE = 5_000;
const EVERY = 5 * 60_000;
const HOUR = 60 * 60_000;
// The engine's lock file in `.git`, and the age at which the engine takes a lock over.
const LOCK = "notoak.lock";
const LOCK_AGE = 120_000;

const CREATE = "Create a private GitHub repository";
const CONNECT = "Connect a repository by its address";
const SYNC_NOW = "Sync Now";
const TURN_OFF = "Turn Off Sync";
const CONTINUE = "Continue";
const CANCEL = "Cancel";
const APPLY = "Apply";
const KEEP = "Keep";
const SYNCED = "Notoak: synced";
const SYNCING = "Notoak: syncing…";
const OFFLINE = "Notoak: offline";
const PAUSED = "Notoak: sync paused";
const OFF = "Sync is off. Your notes and the repository are unchanged.";
const NO_GIT =
  "Sync needs Git 2.39 or later on this computer. Your notes still work without it.";
const NO_GH =
  "Creating a repository needs the GitHub CLI (gh), signed in. You can connect a repository by its address instead.";
const INSIDE =
  "The notes folder is inside another Git repository. Choose a notes folder of its own, then set up sync.";
const OWN_REPOSITORY =
  "The notes folder is already a Git repository of its own. Choose a notes folder that is not, then set up sync.";
const CLOUD =
  "The notes folder looks like it is inside a cloud-drive folder. Two sync tools on one folder can damage it.";
const REFUSED = "That is not a repository address Notoak can use.";
const OTHER_FILES =
  "That repository holds files that are not notes. Choose an empty repository or one that holds only notes.";
const UNKNOWN =
  "Notoak cannot check whether this repository is private. Your notes will be uploaded to it.";
const PUBLIC =
  "Sync is paused: the repository is public, so anyone could read your notes. Make it private, then run Notoak: Sync Now.";
const NOT_NOTOAK =
  "Sync is paused: the notes folder is in the middle of a Git operation started outside Notoak. Finish it, then run Notoak: Sync Now.";
const REWRITTEN =
  "Sync is paused: the repository's history was rewritten. Notoak changed nothing.";

const CLOUD_PATH =
  /[\\/](onedrive[^\\/]*|dropbox|google ?drive|my drive|icloud ?drive|mobile documents|cloudstorage)([\\/]|$)/i;
const GITHUB =
  /^(?:(?:https|ssh):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/|[\w.-]+@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;

export function createSync(
  ui: Ui,
  store: Store,
  folder: () => string,
  device: () => string | undefined,
) {
  let at = folder();
  let on = false;
  let ended = false;
  let timer: NodeJS.Timeout | undefined;
  let every: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  let apply = false;
  let recheck = false;
  // Counts starts and the setups that got an address, so that one left waiting at a question sees it
  // is out of date. A setup cancelled before that replaces nothing.
  let setups = 0;
  // The pause whose message was shown; it is not shown again until sync gets past it.
  let shown: string | undefined;
  let status: string | undefined;
  // The setup changing the folder's git settings; the next one waits for it.
  let attaching: Promise<unknown> = Promise.resolve();
  // Another window's run, waited for by every caller of `running` at once.
  let other: Promise<void> | undefined;

  const saved = (of = at): Saved =>
    (store.get(`sync:${of}`) as Saved | undefined) ?? { on: false };
  const keep = (change: Partial<Saved>, of = at) =>
    store.update(`sync:${of}`, { ...saved(of), ...change });
  function show(text: string | undefined): void {
    status = text;
    ui.status(text);
  }

  // Takes up the state kept for the notes folder in use; when sync is on, runs now and every 5 minutes.
  function start(): void {
    setups += 1;
    stop();
    at = folder();
    on = saved().on;
    if (!on) return;
    every = setInterval(() => void now(), EVERY);
    void now();
  }

  function stop(): void {
    on = false;
    clearTimeout(timer);
    clearInterval(every);
    shown = undefined;
    show(undefined);
  }

  // A note was saved or a note file changed: one run 5 seconds after the last of them.
  function soon(): void {
    if (!on) return;
    clearTimeout(timer);
    timer = setTimeout(() => void now(), AFTER_SAVE);
  }

  // One run at a time; a request during a run makes one more run after it. A window that is off
  // takes up sync turned on in another window; while the kept state is off nothing is loaded.
  function now(): Promise<void> {
    clearTimeout(timer);
    if (!on && (ended || !saved().on)) return Promise.resolve();
    if (!on) {
      start();
      return running ?? Promise.resolve();
    }
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await once();
        } while (again && on);
      } finally {
        running = undefined;
      }
    })();
    return running;
  }

  async function once(): Promise<void> {
    const here = at;
    const state = saved();
    // Turned off in another window: this one stops too, before anything is loaded or started.
    if (!state.on) return stop();
    if (!state.address) return;
    const engine = await load();
    let visibility = state.visibility ?? "unknown";
    if (recheck || Date.now() - (state.checked ?? 0) >= HOUR) {
      recheck = false;
      visibility = await check(here, state.address);
    }
    if (!on || here !== at) return;
    const before = status;
    show(SYNCING);
    const options = { visibility, apply, device: device() };
    apply = false;
    const result = await (state.first ? engine.firstRun : engine.run)(
      here,
      options,
    );
    if (!on || here !== at) return;
    // Another window's run held the lock: the engine did nothing, so an Apply waits for the next run.
    if (result.state === "busy") {
      apply ||= options.apply;
      show(before);
    } else if (result.state === "offline") show(OFFLINE);
    else if (result.state === "paused") await paused(result, state, engine);
    else await synced(state, engine);
    // A second version is written before the upload, so a run that ends offline or paused may have
    // kept one too. The next run does not list it again.
    await twoVersions(result);
  }

  // Asks for the visibility again and keeps the answer for this folder's address, also when sync was
  // turned off or the folder changed meanwhile. After a public answer only a private one ends the
  // pause: a check that failed says nothing new. A folder with no address yet gets this one only with
  // a public answer, so a setup that goes no further still leaves that answer for the next.
  async function check(of: string, address: string): Promise<Visibility> {
    let visibility = await visibilityOf(address);
    if (visibility === "unknown" && isPublic(of, address)) {
      visibility = "public";
    }
    const known = saved(of).address;
    if (known === address || (!known && visibility === "public")) {
      await keep({ address, checked: Date.now(), visibility }, of);
    }
    return visibility;
  }

  function isPublic(of: string, address: string): boolean {
    const last = saved(of);
    return last.address === address && last.visibility === "public";
  }

  async function paused(result: Result, state: Saved, engine: Engine) {
    const message = result.message ?? "";
    if (state.first && /files that are not notes/.test(message)) {
      // The repository was the wrong one: setup is undone, so the next one asks again.
      await keep({ on: false, address: undefined, first: undefined });
      stop();
      void ui.message("error", OTHER_FILES);
      return;
    }
    show(PAUSED);
    const text = pauseText(result, state.address ?? "", engine.redact);
    if (text === shown) return;
    shown = text;
    if (result.reason !== "many-removed") {
      void ui.message("warning", text);
      return;
    }
    void ui.message("warning", text, APPLY, KEEP).then((choice) => {
      if (choice !== APPLY) return;
      apply = true;
      void now();
    });
  }

  async function synced(state: Saved, engine: Engine) {
    shown = undefined;
    show(SYNCED);
    if (state.first) {
      await keep({ first: false });
      void ui.message("info", onText(state.address ?? "", engine.redact));
    }
  }

  async function twoVersions(result: Result) {
    for (const { note, copy } of result.twoVersions) {
      const text = await readFile(join(at, note), "utf8").catch(() => "");
      const from = fromDevice(copy) ?? "another device";
      void ui.message(
        "info",
        `Two versions of “${shownTitle(parse(text))}” were kept. The other one is from ${from}.`,
      );
    }
  }

  // Notoak: Set Up Sync. Sync turns on at the end; its first run then goes on by itself.
  async function setUp(): Promise<void> {
    at = folder();
    const here = at;
    const state = saved();
    const engine = await load();
    if (on) {
      void ui.message("info", onText(state.address ?? "", engine.redact));
      return;
    }
    try {
      await engine.checkGit();
    } catch {
      void ui.message("error", NO_GIT);
      return;
    }
    // A new install has no notes folder until its first note is saved.
    await mkdir(here, { recursive: true });
    if (await insideOther(here, engine)) {
      void ui.message("error", INSIDE);
      return;
    }
    // A repository of the person's own is refused before anything is asked; init changes nothing in
    // a folder that has `.git`.
    const own = existsSync(join(here, ".git"))
      ? await engine.init(here)
      : undefined;
    if (own) {
      void ui.message("error", refusedText(own));
      return;
    }
    if (
      CLOUD_PATH.test(here) &&
      (await ui.message("warning", CLOUD, CONTINUE, CANCEL)) !== CONTINUE
    ) {
      return;
    }
    // A folder set up before keeps its address.
    const address = state.address ?? (await choose(engine));
    if (!address || on || here !== at) return;
    const mine = (setups += 1);
    const isNew = !existsSync(join(here, ".git"));
    // One setup at a time runs init and attach, so the address git has is the one kept. A setup that
    // a newer one replaced meanwhile stops before attach.
    const step = attaching.then(async () => {
      if (mine !== setups) return "replaced";
      const refused = await engine.init(here);
      if (refused || mine !== setups) return refused ?? "replaced";
      return engine.attach(here, address);
    });
    attaching = step.catch(() => {});
    const refused = await step;
    if (refused === "replaced") return;
    if (refused) {
      void ui.message("error", refusedText(refused));
      return;
    }
    const visibility = await check(here, address);
    if (mine !== setups) return;
    const checked = Date.now();
    if (visibility === "public") {
      // The address is kept: once the repository is private, Sync Now sets sync up without asking.
      await keep({ address, checked, visibility });
      void ui.message("warning", PUBLIC);
      return;
    }
    if (
      visibility === "unknown" &&
      (await ui.message("warning", UNKNOWN, CONTINUE, CANCEL)) !== CONTINUE
    ) {
      return;
    }
    // While this question was open, a newer setup may have gone on, or an older check may have found
    // the repository public.
    if (mine !== setups) return;
    if (isPublic(here, address)) {
      void ui.message("warning", PUBLIC);
      return;
    }
    const first = state.first !== false || isNew;
    await keep({ on: true, address, first, checked, visibility });
    if (!first) void ui.message("info", onText(address, engine.redact));
    start();
  }

  // Create a repository with gh, or connect one by its address. Gives the address, or undefined.
  async function choose(engine: Engine): Promise<string | undefined> {
    let choice = await ui.pick([CREATE, CONNECT]);
    if (choice === CREATE) {
      if ((await gh(["auth", "status", "--hostname", "github.com"])).code) {
        choice = await ui.message("error", NO_GH, CONNECT);
      } else {
        const name = (await ui.ask("Repository name", "notoak-notes"))?.trim();
        if (!name) return undefined;
        const made = await gh(["repo", "create", "--private", "--", name]);
        const url = /https:\/\/github\.com\/\S+/.exec(made.out)?.[0];
        if (made.code === 0 && url) return url;
        const why = engine.redact((made.err || made.out).trim());
        void ui.message(
          "error",
          `Notoak could not create the repository: ${why}`,
        );
        return undefined;
      }
    }
    if (choice !== CONNECT) return undefined;
    const typed = await ui.ask("Repository address", undefined, (text) => {
      const address = text.trim();
      if (address === "" || engine.addressOk(address)) return undefined;
      return engine.hasSignIn(address) ? engine.SIGN_IN : REFUSED;
    });
    return typed?.trim() || undefined;
  }

  // Notoak: Sync Now. While sync is off it sets sync up; it shows a pause's message again, and asks
  // the host for the visibility again.
  function syncNow(): Promise<void> {
    if (!on) return setUp();
    shown = undefined;
    recheck = true;
    return now();
  }

  // Notoak: Turn Off Sync, also for sync turned on in another window. A run under way finishes;
  // nothing starts after it, in this window or another.
  async function turnOff(): Promise<void> {
    if (!on && !saved().on) return;
    await keep({ on: false });
    stop();
    await running;
    void ui.message("info", OFF);
  }

  // The status bar item's list.
  async function menu(): Promise<void> {
    const { address } = saved();
    if (!on || !address) return;
    const engine = await load();
    const choice = await ui.pick([
      SYNC_NOW,
      TURN_OFF,
      `Synced with ${engine.redact(address)}`,
    ]);
    if (choice === SYNC_NOW) await syncNow();
    if (choice === TURN_OFF) await turnOff();
  }

  return {
    start,
    soon,
    now,
    setUp,
    syncNow,
    turnOff,
    menu,
    /** The run under way in this window or another, if any: nothing is saved or renamed meanwhile. */
    running: () =>
      running ??
      (other ??= otherRun(join(at, ".git", LOCK))?.finally(
        () => (other = undefined),
      )),
    dispose: () => {
      ended = true;
      on = false;
      clearTimeout(timer);
      clearInterval(every);
    },
  };
}

// Another window's run on this notes folder, seen only by the engine's lock file: until the file is
// gone. A lock older than the engine's takeover age is a run that was stopped, and holds nothing.
// ponytail: a run of another window that lasts longer than that age stops holding saves.
function otherRun(lock: string): Promise<void> | undefined {
  if (!held(lock)) return undefined;
  return new Promise((done) => {
    const every = setInterval(() => {
      if (held(lock)) return;
      clearInterval(every);
      done();
    }, 250);
  });
}

function held(lock: string): boolean {
  try {
    return Date.now() - statSync(lock).mtimeMs < LOCK_AGE;
  } catch {
    return false;
  }
}

// The engine, loaded the first time sync is used.
async function load() {
  const [git, setup, run] = await Promise.all([
    import("./sync/git"),
    import("./sync/setup"),
    import("./sync/run"),
  ]);
  return { ...git, ...setup, ...run };
}

function onText(address: string, redact: (text: string) => string): string {
  return `Sync is on. Your notes sync with ${redact(address)}.`;
}

function pauseText(
  { reason, message = "" }: Result,
  address: string,
  redact: (text: string) => string,
): string {
  switch (reason) {
    case "no-git":
      return NO_GIT;
    case "public":
      return PUBLIC;
    case "rewritten":
      return REWRITTEN;
    case "sign-in":
      return `Sync is paused: Git could not sign in to ${hostOf(address)}. Sign in with Git in a terminal, then run Notoak: Sync Now.`;
    case "many-removed":
      return `Sync is paused: another computer removed ${/removes (\d+)/.exec(message)?.[1] ?? "many"} notes.`;
    case "missing":
      return `Sync is paused: the repository at ${redact(address)} was not found.`;
  }
  // The engine's other "not Notoak's state" checks are about its own setup, and keep git's words.
  if (reason === "not-notoak" && /branch|detached|in progress/.test(message)) {
    return NOT_NOTOAK;
  }
  return `Sync is paused: ${message}`;
}

/** The device in a second version's file name, `<name> (from <device>).txt`. */
export function fromDevice(path: string): string | undefined {
  return / \(from (.+)\)(?: \d+)?\.txt$/i.exec(path)?.[1];
}

function hostOf(address: string): string {
  const scp = /^[^@/]+@([^:/]+):/.exec(address);
  if (scp) return scp[1]!;
  try {
    return new URL(address).hostname;
  } catch {
    return address;
  }
}

// The message for a refusal of init or attach.
function refusedText(refused: { reason: string; message: string }): string {
  if (refused.reason === "no-git") return NO_GIT;
  if (refused.reason !== "not-notoak") return refused.message;
  return /of its own/.test(refused.message) ? OWN_REPOSITORY : INSIDE;
}

// A folder inside another repository. Its own repository, from an earlier setup, is fine.
async function insideOther(folder: string, engine: Engine): Promise<boolean> {
  if (existsSync(join(folder, ".git"))) return false;
  const args = ["rev-parse", "--show-toplevel"];
  return (await engine.runGit(folder, args, undefined, {}, true)).code === 0;
}

// Public or private, by gh, for a GitHub address only. Anything else is "unknown", never "private".
async function visibilityOf(address: string): Promise<Visibility> {
  const repo = GITHUB.exec(address);
  if (!repo) return "unknown";
  const { code, out } = await gh([
    "repo",
    "view",
    "--json",
    "visibility",
    "--jq",
    ".visibility",
    "--",
    `github.com/${repo[1]}/${repo[2]}`,
  ]);
  const answer = code === 0 ? out.trim().toUpperCase() : "";
  if (answer === "PUBLIC") return "public";
  return answer === "PRIVATE" ? "private" : "unknown";
}

// The GitHub CLI, never through a shell and never asking anything. A missing gh gives a code too.
function gh(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(
      "gh",
      args,
      {
        timeout: 120_000,
        windowsHide: true,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
      },
      (error, out, err) => {
        const code = !error
          ? 0
          : typeof error.code === "number"
            ? error.code
            : -1;
        resolve({ code, out, err });
      },
    );
  });
}

/**
 * A file or a folder in the notes folder was removed, by a sync run for example; for a folder the
 * editor reports only the folder. Once the run under way has ended, a note at that path or inside it
 * that is still gone has its tabs closed: typing in a clean tab left open would make the old file
 * again. They stay open when the note holds unsaved typing, which still becomes a note, or no text,
 * as a note emptied and saved by hand whose empty file was removed: there is nothing old in it.
 */
export async function closeIfGone(
  gone: string,
  running: Promise<void> | undefined,
  documents: () => readonly {
    uri: { fsPath: string };
    isDirty: boolean;
    getText(): string;
  }[],
  close: (isClosed: (path: string) => boolean) => PromiseLike<unknown>,
): Promise<void> {
  await running;
  const open = documents();
  const isKept = (path: string) =>
    existsSync(path) ||
    open.some(
      (document) =>
        document.uri.fsPath === path &&
        (document.isDirty || !isNote(parse(document.getText()))),
    );
  await close((path) => isAt(gone, path) && !isKept(path));
}

// The path itself, or a path inside it.
function isAt(gone: string, path: string): boolean {
  const inside = relative(gone, path);
  return (
    inside === "" || (!isAbsolute(inside) && !/^\.\.([\\/]|$)/.test(inside))
  );
}
