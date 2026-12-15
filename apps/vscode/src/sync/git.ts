// Starting the installed git for sync (docs/15-sync-engine.md, "Running git"). Nothing here imports
// vscode; the one place git is started is `runGit`.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname } from "node:path";

export type Reason =
  | "no-git"
  | "sign-in"
  | "public"
  | "many-removed"
  | "not-notoak"
  | "rewritten"
  | "missing"
  | "other";

// Why a run ended early. "offline" is not a pause: the run ends and its commits wait for the next one.
// "stopped" is only for tests that stop a run between its steps.
export class Stop extends Error {
  constructor(
    readonly reason: Reason | "offline" | "stopped",
    message: string,
  ) {
    super(redact(message));
  }
}

export interface Output {
  code: number;
  out: string;
  err: string;
}

// Turned off for every call only, so the person's own settings are never changed: line-ending
// conversion, hooks, commit signing and quoted paths. Only https and ssh may reach a host; a setting
// of the person's own for one protocol still wins, and a transport that runs a command never does.
const PER_CALL = [
  ["core.autocrlf", "false"],
  ["core.safecrlf", "false"],
  ["core.hooksPath", devNull],
  ["commit.gpgSign", "false"],
  ["core.quotePath", "false"],
  ["protocol.allow", "never"],
  ["protocol.https.allow", "always"],
  ["protocol.ssh.allow", "always"],
  ["protocol.ext.allow", "never"],
].flatMap(([key, value]) => ["-c", `${key}=${value}`]);

const TIME_LIMIT = 120_000;

// Git in `folder`, never through a shell. `input` is written to git's standard input. Git never looks
// for a repository above the notes folder unless `searchUp` is set.
export function runGit(
  folder: string,
  args: string[],
  input?: string,
  env: NodeJS.ProcessEnv = {},
  searchUp = false,
): Promise<Output> {
  const base: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    LC_ALL: "C",
  };
  delete base.GIT_DIR;
  delete base.GIT_WORK_TREE;
  delete base.GIT_INDEX_FILE;
  if (!searchUp) base.GIT_CEILING_DIRECTORIES = dirname(folder);
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      [...PER_CALL, ...args],
      {
        cwd: folder,
        env: { ...base, ...env },
        timeout: TIME_LIMIT,
        maxBuffer: 256 * 1024 * 1024,
        windowsHide: true,
      },
      (error, out, err) => {
        if (error?.code === "ENOENT") {
          // Node gives ENOENT for a missing folder too; git itself was found by `checkGit` first.
          const missing = folder !== tmpdir() && !existsSync(folder);
          reject(
            missing
              ? new Stop("other", `The folder ${folder} does not exist.`)
              : new Stop("no-git", "Git is not installed."),
          );
        } else if (error?.killed) {
          resolve({ code: -1, out, err: "git timed out after 120 seconds" });
        } else {
          // A signal or an output too large ends git with no number: never a success.
          const code = error
            ? typeof error.code === "number"
              ? error.code
              : -1
            : 0;
          resolve({ code, out, err: err || error?.message || "" });
        }
      },
    );
    // Git may end before reading all of its input; its own exit code tells what happened.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input ?? "");
  });
}

// Git's version is checked before anything else: 2.39 is the first whose `merge-tree --write-tree`
// labels each message with its kind, which the engine reads (docs/15-sync-engine.md).
export async function checkGit(): Promise<void> {
  const { out } = await runGit(tmpdir(), ["--version"]);
  if (!versionOk(out)) {
    throw new Stop("no-git", "Git 2.39 or later is needed.");
  }
}

export function versionOk(versionText: string): boolean {
  const match = /git version (\d+)\.(\d+)/.exec(versionText);
  if (!match) return false;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major > 2 || (major === 2 && minor >= 39);
}

// The first group that matches git's message decides. Sign-in and a missing repository come before
// "offline", because git words those as a failed access too.
const MEANINGS: [RegExp, Reason | "offline"][] = [
  [
    /could not read (username|password)|terminal prompts disabled|authentication failed|invalid username or password|permission denied \(|host key verification failed|returned error: 40[13]/i,
    "sign-in",
  ],
  [
    /repository .*not found|repository not found|does not appear to be a git repository|returned error: 404/i,
    "missing",
  ],
  [
    /could not resolve (host|hostname|proxy)|failed to connect|connection (refused|timed out|reset|closed)|network is unreachable|timed out|could not read from remote repository|unable to access/i,
    "offline",
  ],
];

export function meaningOf(gitMessage: string): Reason | "offline" {
  return MEANINGS.find(([pattern]) => pattern.test(gitMessage))?.[1] ?? "other";
}

// An address's user and password part is never shown, in any message.
export function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*@/gi, "$1");
}

export const SIGN_IN =
  "Remove the name or token before the @ from the address, and sign in with Git instead. Notoak does not store sign-in details.";

// Whether an https:// address has a name, password or token in it. Git would keep it in the
// repository's settings as plain text, so it is refused; with ssh the user is no secret. Any "@"
// counts: git and the URL class disagree on where the host starts after a "\" or a "/" in a password.
export function hasSignIn(address: string): boolean {
  return /^https:.*@/i.test(address);
}

// A repository address: https://, ssh:// or user@host:path, with no sign-in in it. Anything else,
// such as a transport that runs a command or an address git could read as an option, is refused.
export function addressOk(address: string): boolean {
  if (address.startsWith("-") || /[\s\p{Cc}]/u.test(address)) return false;
  const scp = /^[\w.-]+@([\w.-]+):(?!\/\/)(.+)$/.exec(address);
  if (scp) return !scp[1]!.startsWith("-") && !scp[2]!.startsWith("-");
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  return (
    (url.protocol === "https:" || url.protocol === "ssh:") &&
    url.hostname !== "" &&
    !url.hostname.startsWith("-") &&
    !url.username.startsWith("-") &&
    url.password === "" &&
    !hasSignIn(address)
  );
}

// Git in one notes folder: `call` returns git's output whatever its exit code; `must` turns a failure
// into the pause or offline state git's message stands for.
export function gitIn(folder: string, env: NodeJS.ProcessEnv = {}) {
  const call = (args: string[], input?: string, more: NodeJS.ProcessEnv = {}) =>
    runGit(folder, args, input, { ...env, ...more });
  const must = async (
    args: string[],
    input?: string,
    more?: NodeJS.ProcessEnv,
  ) => {
    const result = await call(args, input, more);
    if (result.code !== 0) {
      const message = result.err.trim() || `git ${args[0]} failed`;
      throw new Stop(meaningOf(message), message);
    }
    return result.out;
  };
  return { call, must };
}

export type Git = ReturnType<typeof gitIn>;
