/* oxlint-disable import/no-mutable-exports, no-console, node/no-process-env, promise/always-return, typescript/no-non-null-assertion, typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion, typescript/strict-void-return, unicorn/prefer-export-from -- throwaway experiment, never merged */
/** Throwaway: starts, kills and restarts workers. `node experiments.ts <experiment>` prints what happened. */
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

import type { WorkerOptions } from "./worker.ts";

type Event = { at: number; event: string; [key: string]: unknown };

const zero = Date.now();
const say = (text: string) =>
  console.log(`${((Date.now() - zero) / 1000).toFixed(2).padStart(7)}s  ${text}`);

export const folder = mkdtempSync(join(tmpdir(), "workflow-spike-"));
let files = 0;
export const newFile = () => join(folder, `workflows-${(files += 1)}.db`);

const running = new Set<ChildProcess>();

export const start = (options: WorkerOptions) =>
  startScript("worker.ts", [JSON.stringify(options)]);

export function startScript(script: string, args: string[]) {
  const child = spawn(process.execPath, [join(import.meta.dirname, script), ...args], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, ...extraEnv },
  });
  running.add(child);
  const events: Event[] = [];
  const waiting = new Set<() => void>();
  const wake = () => waiting.forEach((check) => check());
  createInterface({ input: child.stdout! }).on("line", (line) => {
    if (!line.startsWith('{"at"')) {
      say(`     ${line.slice(0, 400)}`);
      return;
    }
    const { at, event, ...data } = JSON.parse(line) as Event;
    events.push({ at, event, ...data });
    say(`  [${child.pid}] +${((at - zero) / 1000).toFixed(2)}s ${event} ${JSON.stringify(data)}`);
    wake();
  });
  const exited = once(child, "exit").then(([code, signal]) => {
    running.delete(child);
    say(`  [${child.pid}] exited ${signal ?? code}`);
    wake();
  });
  /** The event, or undefined when the process ended or `ms` passed without one. */
  const until = async (event: string, match: Record<string, unknown> = {}, ms = 120_000) => {
    const deadline = Date.now() + ms;
    const find = () =>
      events.find((e) => e.event === event && Object.entries(match).every(([k, v]) => e[k] === v));
    while (!find() && running.has(child) && Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, deadline - Date.now());
        const check = () => {
          clearTimeout(timer);
          waiting.delete(check);
          resolve();
        };
        waiting.add(check);
      });
    }
    return find();
  };
  return {
    until,
    count: (event: string, match: Record<string, unknown> = {}) =>
      events.filter((e) => e.event === event && Object.entries(match).every(([k, v]) => e[k] === v))
        .length,
    exited,
    kill: async () => {
      say(`kill -9 ${child.pid}`);
      child.kill("SIGKILL");
      await exited;
    },
    stop: async () => {
      const from = Date.now();
      child.kill("SIGTERM");
      await exited;
      say(`stopping took ${((Date.now() - from) / 1000).toFixed(1)} s`);
    },
  };
}

export let extraEnv: Record<string, string> = {};
export const setEnv = (env: Record<string, string>) => {
  extraEnv = env;
};
export { say, sleep };

process.once("exit", () => {
  running.forEach((child) => child.kill("SIGKILL"));
  rmSync(folder, { recursive: true, force: true });
});
