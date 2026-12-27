import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

import { compareNative } from "./native-changes.ts";

/** Fails when `HEAD` changes the native app since the given commit, but not its minor or major version. */
const [base] = process.argv.slice(2);
if (!base) {
  process.stderr.write("Name the commit to compare with, such as `origin/main`.\n");
  process.exit(1);
}

const root = join(import.meta.dirname, "../../..");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function readSources(commit: string) {
  return {
    lockfile: git("show", `${commit}:pnpm-lock.yaml`),
    config: git("show", `${commit}:apps/mobile/app.config.ts`),
    json: git("show", `${commit}:apps/mobile/app.json`),
    packageJson: git("show", `${commit}:apps/mobile/package.json`),
  };
}

const { changes, isRaised } = compareNative(readSources(base), readSources("HEAD"));
process.stdout.write(
  changes.length === 0
    ? "The native app is the same.\n"
    : `Changed in the native app:\n${changes.map((change) => `  ${change}\n`).join("")}`,
);
if (changes.length > 0 && !isRaised) {
  process.stderr.write(
    "\nRaise the minor version in apps/mobile/package.json, such as from 0.2.1 to 0.3.0. Without that, apps that are installed now would get JavaScript that needs the new native code.\n",
  );
  process.exit(1);
}
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `native=${changes.length > 0}\n`);
}
