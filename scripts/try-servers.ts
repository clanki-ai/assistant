import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Only uses what Node itself provides, because the teardown also runs without dependencies. */

/** Longer than the server takes at most, because killing it leaves its AI programs running. */
const STOP_TIMEOUT_MS = 15_000;
/** Has a file for each server, named after it, with the path of its temporary folder. */
const REGISTRY = ".data/try";

/** Files in the temporary folder of a server, which only the user can open. */
export const getFiles = (folder: string) => ({
  home: join(folder, "home"),
  log: join(folder, "server.log"),
  cookies: join(folder, "cookies"),
  port: join(folder, "port"),
  /** The program that runs for this server now: first the installation, then the server. */
  process: join(folder, "process"),
  checkout: join(folder, "checkout"),
});

/** Null when it has ended. In UTC, because a process of another shell must read the same. */
function readStartTime(pid: number): string | null {
  const { stdout } = spawnSync("ps", ["-o", "stat=,lstart=", "-p", String(pid)], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const [, state, startTime] = /^\s*(\S+)\s+(.*\S)\s*$/.exec(stdout) ?? [];
  // One that has ended stays in the list until its parent has noticed.
  return state === undefined || startTime === undefined || state.includes("Z") ? null : startTime;
}

/** Null when it has ended, also when another process has its pid now. */
export function findProcess(folder: string): number | null {
  const file = getFiles(folder).process;
  if (!existsSync(file)) {
    return null;
  }
  const [, pid, startTime] = /^(\d+) (.+)$/.exec(readFileSync(file, "utf8")) ?? [];
  return pid !== undefined && readStartTime(Number(pid)) === startTime ? Number(pid) : null;
}

/** Runs on when this process ends, which waits for it unless the caller calls `unref()`. */
export function startProcess(
  folder: string,
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
) {
  const log = openSync(getFiles(folder).log, "a", 0o600);
  const child = spawn(command, args, { ...options, detached: true, stdio: ["ignore", log, log] });
  if (child.pid === undefined) {
    throw new Error(`${command} could not be started.`);
  }
  writeFileSync(getFiles(folder).process, `${child.pid} ${readStartTime(child.pid) ?? ""}`);
  return child;
}

export function findFolder(worktree: string, name: string): string | null {
  const file = join(worktree, REGISTRY, name);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

export function createFolder(worktree: string, name: string): string {
  // Without links, because Vite compares real paths when it refuses to serve the data.
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "clanki-try-"));
  mkdirSync(join(worktree, REGISTRY), { recursive: true });
  writeFileSync(join(worktree, REGISTRY, name), folder);
  return folder;
}

function signalGroup(pid: number, name: NodeJS.Signals) {
  try {
    process.kill(-pid, name);
  } catch {
    // It has ended already.
  }
}

export async function stopTryServer(worktree: string, name: string): Promise<void> {
  const folder = findFolder(worktree, name);
  if (folder === null) {
    return;
  }
  const pid = findProcess(folder);
  if (pid !== null) {
    signalGroup(pid, "SIGTERM");
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (findProcess(folder) !== null && Date.now() < deadline) {
      await sleep(100);
    }
    // Also what the server leaves behind.
    signalGroup(pid, "SIGKILL");
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });

  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: worktree,
      encoding: "utf8",
      stdio: "pipe",
    });
  const { checkout } = getFiles(folder);
  if (git("worktree", "list", "--porcelain").split("\n").includes(`worktree ${checkout}`)) {
    // Twice, because git locks a worktree until it is complete.
    git("worktree", "remove", "--force", "--force", checkout);
  }
  rmSync(join(worktree, REGISTRY, name));
}

/** The names of the servers it stopped. */
export async function stopTryServers(worktree: string): Promise<string[]> {
  const registry = join(worktree, REGISTRY);
  const names = existsSync(registry) ? readdirSync(registry) : [];
  await Promise.all(names.map((name) => stopTryServer(worktree, name)));
  return names;
}
