import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Runs the checks and prints only what failed. The rest goes to a log. */

const root = dirname(import.meta.dirname);
const LOG = join(root, ".data/check.log");
/** Of the output of one check. The end has the totals. */
const FIRST_LINES = 120;
const LAST_LINES = 10;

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
  });
  let output = "";
  const append = (chunk: string) => {
    output += chunk;
  };
  // Both in one text, in the order in which they arrive.
  child.stdout.setEncoding("utf8").on("data", append);
  child.stderr.setEncoding("utf8").on("data", append);
  await once(child, "close");
  output = output.trim();
  const passed = child.exitCode === 0;
  appendFileSync(LOG, `===== ${name}: exit code ${child.exitCode} =====\n${output}\n\n`);
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  console.info(`${passed ? "passed" : "FAILED"}  ${name} (${seconds}s)`);
  return { name, passed, output };
}

mkdirSync(dirname(LOG), { recursive: true });
writeFileSync(LOG, "");

const tests = process.argv.includes("--changed") ? "check:changed-tests" : "check:tests";
const results = await Promise.all(
  ["check:code", "check:boundaries", "check:deps"].map((name) => run(name)),
);
if (results.every(({ passed }) => passed)) {
  // Not next to the others, which would slow down tests that depend on time.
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
