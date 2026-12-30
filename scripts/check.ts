import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Runs the checks and prints only what failed. The rest goes to a log. */

const root = dirname(import.meta.dirname);
const LOG = join(root, ".data/check.log");
/** Of the output of one check. The end has the totals. */
const FIRST_LINES = 120;
const LAST_LINES = 10;
/** In minutes. Tests that hang would keep those of all other worktrees waiting. */
const TIME_LIMIT = 10;
/** What `lockf` answers when another process has the lock. */
const LOCKED = 75;

function shorten(output: string): string {
  const lines = output.split("\n");
  const omitted = lines.length - FIRST_LINES - LAST_LINES;
  return omitted <= 0
    ? output
    : [
        ...lines.slice(0, FIRST_LINES),
        `\n… ${omitted} of ${lines.length} lines left out, see the log …\n`,
        ...lines.slice(-LAST_LINES),
      ].join("\n");
}

async function run(name: string, args: string[] = []) {
  const start = performance.now();
  const child = spawn(join(root, "node_modules/.bin/vp"), ["run", name, ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    // In a group of its own, to stop it together with the processes that it starts.
    detached: true,
  });
  let output = "";
  const append = (chunk: string) => {
    output += chunk;
  };
  // Both in one text, in the order in which they arrive.
  child.stdout.setEncoding("utf8").on("data", append);
  child.stderr.setEncoding("utf8").on("data", append);
  const stop = () => {
    if (child.pid !== undefined) {
      process.kill(-child.pid, "SIGKILL");
    }
  };
  process.once("exit", stop);
  const limit = setTimeout(() => {
    output += `\nStopped, because it took more than ${TIME_LIMIT} minutes.`;
    stop();
  }, TIME_LIMIT * 60_000);
  await once(child, "close");
  clearTimeout(limit);
  process.off("exit", stop);
  output = output.trim();
  const passed = child.exitCode === 0;
  appendFileSync(LOG, `===== ${name}: exit code ${child.exitCode} =====\n${output}\n\n`);
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  console.info(`${passed ? "passed" : "FAILED"}  ${name} (${seconds}s)`);
  return { name, passed, output };
}

/**
 * One worktree at a time runs its tests on this Mac: together most finish later, and need the memory
 * of all. The system drops the lock when this process ends. Other systems do not have `lockf`.
 */
async function waitForOtherTests() {
  if (process.platform !== "darwin") {
    return;
  }
  const lock = openSync(join(tmpdir(), "clanki-tests.lock"), "a");
  const lockf = async (...options: string[]) => {
    const child = spawn("/usr/bin/lockf", [...options, "3"], {
      stdio: ["ignore", "inherit", "inherit", lock],
    });
    await once(child, "close");
    return child.exitCode;
  };
  let status = await lockf("-s", "-t", "0");
  if (status === LOCKED) {
    console.info("waiting for the tests of another worktree");
    status = await lockf();
  }
  if (status !== 0) {
    throw new Error("Could not lock the tests of this Mac.");
  }
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, () => process.exit(1));
}

mkdirSync(dirname(LOG), { recursive: true });
writeFileSync(LOG, "");

const tests = process.argv.includes("--changed") ? "check:changed-tests" : "check:tests";
const results = await Promise.all(
  ["check:code", "check:boundaries", "check:deps"].map((name) => run(name)),
);
if (results.every(({ passed }) => passed)) {
  // Not next to the others, which would slow down tests that depend on time.
  await waitForOtherTests();
  results.push(await run(tests, ["--reporter=agent"]));
} else {
  // They take most of the time, and have to run again after the fix.
  console.info(`skipped ${tests}: fix the checks above first`);
}

const failed = results.filter(({ passed }) => !passed);
for (const { name, output } of failed) {
  console.info(`\n===== ${name} =====\n${shorten(output)}`);
}
console.info(`\nFull output: ${LOG}`);
if (failed.length === 0) {
  console.info("PASSED: all checks");
} else {
  console.info(`FAILED: ${failed.map(({ name }) => name).join(", ")}`);
  process.exitCode = 1;
}
