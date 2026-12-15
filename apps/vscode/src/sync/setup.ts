// Setting a notes folder up for sync (docs/15-sync-engine.md, "Setup functions"). After `init` and
// `attach`, the first run is `firstRun` in run.ts.

import { realpath } from "node:fs/promises";

import {
  addressOk,
  checkGit,
  gitIn,
  hasSignIn,
  redact,
  runGit,
  SIGN_IN,
  Stop,
  type Reason,
} from "./git";

export interface Refusal {
  reason: Reason;
  message: string;
}

// Makes the notes folder a repository of its own. One that Notoak made is kept as it is: it has no
// commit yet, or its first run recorded `notoak.branch`. Any other repository is refused, so its
// branch, address and history are never touched, and so is a folder inside another repository.
export function init(folder: string): Promise<Refusal | undefined> {
  return refusal(async () => {
    await checkGit();
    const top = await runGit(
      folder,
      ["rev-parse", "--show-toplevel"],
      undefined,
      {},
      true,
    );
    if (top.code === 0) {
      if (!(await same(top.out.trim(), folder))) {
        throw new Stop(
          "not-notoak",
          "The notes folder is inside another repository.",
        );
      }
      const git = gitIn(folder);
      const commits = (await git.must(["rev-list", "-n", "1", "--all"])).trim();
      const ours = (await git.call(["config", "notoak.branch"])).code === 0;
      if (commits && !ours) {
        throw new Stop(
          "not-notoak",
          "The notes folder is already a repository of its own.",
        );
      }
      return;
    }
    await gitIn(folder).must(["init", "-q", "--initial-branch=main"]);
  });
}

// Sets the repository's address. It is checked before git is started.
export function attach(
  folder: string,
  address: string,
): Promise<Refusal | undefined> {
  if (!addressOk(address)) {
    return Promise.resolve({
      reason: "other",
      message: hasSignIn(address)
        ? SIGN_IN
        : "Use an https://, ssh:// or user@host:path address, without a password.",
    });
  }
  return refusal(async () => {
    await gitIn(folder).must(["config", "remote.origin.url", address]);
  });
}

async function refusal(
  step: () => Promise<void>,
): Promise<Refusal | undefined> {
  try {
    await step();
    return undefined;
  } catch (error) {
    if (
      error instanceof Stop &&
      error.reason !== "offline" &&
      error.reason !== "stopped"
    ) {
      return { reason: error.reason, message: error.message };
    }
    return {
      reason: "other",
      message: redact(error instanceof Error ? error.message : String(error)),
    };
  }
}

async function same(one: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([realpath(one), realpath(other)]);
  return process.platform === "win32"
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}
