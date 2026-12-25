import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname } from "node:path";

import packageJson from "../package.json" with { type: "json" };
import { addWorktreeHome } from "./worktree-home.ts";

/**
 * Prepares a new git worktree. T3 Code runs it before the agent starts (see `t3.json`). There are
 * no dependencies yet, so this may only use what Node itself provides.
 */
const worktree = dirname(import.meta.dirname);
const install = ["--dir", worktree, "install", "--frozen-lockfile"];

function run(command: string, args: string[]): number {
  // Outside the project, because npm refuses to run in it on another Node version.
  const result = spawnSync(command, args, { cwd: tmpdir(), stdio: "inherit" });
  return result.status ?? 1;
}

addWorktreeHome(worktree);

const hasPnpm = spawnSync("pnpm", ["--version"], { cwd: tmpdir() }).status === 0;
if (hasPnpm) {
  process.exitCode = run("pnpm", install);
} else {
  process.exitCode = run("npm", [
    "exec",
    "--yes",
    `--package=${packageJson.packageManager}`,
    "--",
    "pnpm",
    ...install,
  ]);
  console.warn(
    "pnpm is not installed. `pnpm dev` needs it: run `npm install -g pnpm` in your home folder.",
  );
}
