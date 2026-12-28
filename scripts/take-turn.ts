import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Runs a command that takes the whole Mac, and lets only a few of those run at once, whatever worktree
 * they are of. More than that take turns, because together they take longer and run into time limits.
 */

const TURNS = 2;
/** What `lockf` answers when another process has the lock. */
const LOCKED = 75;
const locks = join(homedir(), "Library/Caches/clanki-turns");

/** Null when another process has it. The system drops a lock once all processes with it open are gone. */
function tryLock(name: string): number | null {
  const lock = openSync(join(locks, name), "a");
  const { status } = spawnSync("/usr/bin/lockf", ["-s", "-t", "0", "3"], {
    stdio: ["ignore", "inherit", "inherit", lock],
  });
  if (status === 0) {
    return lock;
  }
  closeSync(lock);
  if (status !== LOCKED) {
    throw new Error("Could not lock a turn on this Mac.");
  }
  return null;
}

async function waitForTurn(): Promise<number> {
  mkdirSync(locks, { recursive: true });
  for (let isFirst = true; ; isFirst = false) {
    for (let turn = 0; turn < TURNS; turn += 1) {
      const lock = tryLock(String(turn));
      if (lock !== null) {
        return lock;
      }
    }
    if (isFirst) {
      console.info(`Waiting: ${TURNS} other test runs are busy on this Mac.`);
    }
    await sleep(500);
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  throw new Error("Name the command to run.");
}
// Other computers, such as those of CI, run one at a time as it is.
const lock = process.platform === "darwin" ? await waitForTurn() : "ignore";
// The command has the lock open too, so it keeps the turn when only this process is killed.
const child = spawn(command, args, { stdio: ["inherit", "inherit", "inherit", lock] });
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
