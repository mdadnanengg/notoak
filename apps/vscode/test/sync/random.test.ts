// Many small edits, moves and removals on two computers with runs in between, from a fixed seed. At the
// end both folders hold the same notes, and every line typed and not removed by its own author is in
// some note.

import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test } from "vitest";

import { computer, host, notes, put, read, sync } from "./helper";

const SEED = 20261211;
const STEPS = 300;

// A small seeded random number generator (mulberry32), so every run makes the same choices.
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test(
  `${STEPS} random steps from seed ${SEED}: both folders equal, no line lost`,
  { timeout: 300_000 },
  async () => {
    const random = seeded(SEED);
    const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]!;
    const hostPath = host();
    const sides: Record<string, string> = {
      laptop: await computer(hostPath, "laptop", { "start.txt": "start\n" }),
      desk: await computer(hostPath, "desk"),
    };
    const typed = new Set<string>();
    const removed = new Set<string>();
    let count = 0;

    for (let step = 0; step < STEPS; step += 1) {
      const side = pick(Object.keys(sides));
      const path = sides[side]!;
      const names = Object.keys(notes(path));
      const roll = random();
      if (roll < 0.15) {
        expect(await sync(path, { apply: true })).toMatchObject({
          state: "synced",
        });
        continue;
      }
      const line = `${side}-${++count}`;
      if (roll < 0.3 || names.length === 0) {
        typed.add(line);
        put(path, `n${count}.txt`, `${line}\n`);
        continue;
      }
      const name = pick(names);
      const lines = read(path, name).split("\n").filter(Boolean);
      const own = lines.filter((each) => each.startsWith(`${side}-`));
      if (roll < 0.75) {
        typed.add(line);
        lines.splice(Math.floor(random() * (lines.length + 1)), 0, line);
        put(path, name, `${lines.join("\n")}\n`);
      } else if (roll < 0.85 && own.length > 0) {
        const gone = pick(own);
        removed.add(gone);
        put(
          path,
          name,
          `${lines.filter((each) => each !== gone).join("\n")}\n`,
        );
      } else if (roll < 0.95) {
        const to = join(`f${Math.floor(random() * 3)}`, basename(name));
        if (existsSync(join(path, to))) continue;
        mkdirSync(join(path, to, ".."), { recursive: true });
        renameSync(join(path, name), join(path, to));
      } else if (lines.length === own.length) {
        // Only a note whose every line this computer typed is removed by it.
        own.forEach((each) => removed.add(each));
        rmSync(join(path, name));
      }
    }

    for (let round = 0; round < 3; round += 1) {
      for (const path of Object.values(sides)) {
        expect(await sync(path, { apply: true })).toMatchObject({
          state: "synced",
        });
      }
    }
    const laptop = notes(sides.laptop!);
    expect(notes(sides.desk!)).toEqual(laptop);
    const kept = new Set(
      Object.values(laptop).flatMap((text) => text.split("\n")),
    );
    expect(
      [...typed].filter((line) => !removed.has(line) && !kept.has(line)),
    ).toEqual([]);
  },
);
