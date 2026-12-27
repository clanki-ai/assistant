import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname } from "node:path";

import packageJson from "../package.json" with { type: "json" };
import { addWorktreeHome } from "./worktree-home.ts";

/** Runs before the dependencies are installed, so this may only use what Node itself provides. */
const worktree = dirname(import.meta.dirname);
const install = ["--dir", worktree, "install", "--frozen-lockfile"];

function run(command: string, args: string[]): number {
  // npm refuses to run in the project on another Node version.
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
