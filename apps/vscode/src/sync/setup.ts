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

// Makes the notes folder a repository of its own. A folder that already is one is kept as it is; a
// folder inside another repository is refused.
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
      if (await same(top.out.trim(), folder)) return;
      throw new Stop(
        "not-notoak",
        "The notes folder is inside another repository.",
      );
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
