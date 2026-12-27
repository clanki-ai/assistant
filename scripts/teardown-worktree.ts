import { execFileSync } from "node:child_process";
import { existsSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { stopTryServers } from "./try-servers.ts";
import { isServerOf } from "./worktree-server.ts";

/** Not `.data`: a settled thread can be continued, and nothing recreates its rows or its AI sign-in. */
const REBUILDABLE = new Set(["node_modules", "dist", ".tanstack", ".vitest", "build", "ios"]);
const STOP_TIMEOUT_MS = 8_000;

const worktree = realpathSync(dirname(import.meta.dirname));

function run(command: string, args: string[]): string {
  return execFileSync(command, args, { cwd: worktree, encoding: "utf8" });
}

function workingDirectory(pid: number): string | null {
  try {
    return existsSync("/proc/self/cwd")
      ? readlinkSync(`/proc/${pid}/cwd`)
      : (/^n(.*)$/m.exec(run("lsof", ["-a", "-d", "cwd", "-p", String(pid), "-Fn"]))?.[1] ?? null);
  } catch {
    return null;
  }
}

function findServers(): number[] {
  return run("ps", ["-axo", "pid=,args="])
    .split("\n")
    .flatMap((line) => {
      const [, pid, command] = /^\s*(\d+) (.*)$/.exec(line) ?? [];
      if (pid === undefined || command === undefined) {
        return [];
      }
      const isServer = isServerOf(worktree, command, () => workingDirectory(Number(pid)));
      return isServer ? [Number(pid)] : [];
    });
}

function signal(pids: number[], name: NodeJS.Signals) {
  for (const pid of pids) {
    try {
      process.kill(pid, name);
    } catch {
      // It has ended already.
    }
  }
}

async function main() {
  if (run("git", ["rev-parse", "--git-dir"]) === run("git", ["rev-parse", "--git-common-dir"])) {
    throw new Error("This is the main checkout. Only worktrees are cleaned up.");
  }

  // Its server of `main` runs outside of this worktree.
  await stopTryServers(worktree);

  const servers = findServers();
  // portless removes its route when it is asked to stop.
  signal(servers, "SIGTERM");
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (findServers().length > 0 && Date.now() < deadline) {
    await sleep(200);
  }
  signal(findServers(), "SIGKILL");
  console.info(`Stopped ${servers.length} server processes.`);

  const ignored = run("git", ["ls-files", "-oi", "--exclude-standard", "--directory", "-z"]);
  for (const path of ignored.split("\0")) {
    if (path.endsWith("/") && REBUILDABLE.has(basename(path))) {
      rmSync(join(worktree, path), { recursive: true, force: true });
      console.info(`Deleted ${path}`);
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
