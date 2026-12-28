import { fork, type ChildProcess, type Serializable } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";

/** Longer than `stop-limits.ts` of the server. */
const STOP_TIMEOUT_MS = 15_000;

export type Server = {
  exited: Promise<void>;
  isRunning: () => boolean;
  stop: () => Promise<void>;
};

type ServerOptions = {
  /** Runs `entry` in a process of its own. */
  host: string;
  entry: string;
  /** The server reads `.env` from here. */
  home: string;
  /** Next to the environment of this process. */
  env: Record<string, string>;
  logFile: string;
  /** Without one it waits forever, because a new version can take long to update the database. */
  startTimeoutMs?: number;
  /** Null for a message that needs no reply. */
  answer: (message: unknown) => Promise<Serializable | null>;
};

/** Runs `host.ts` with the server. */
export const hostFile = join(import.meta.dirname, "host.ts");

/** Only our own child can say that it listens, because another program could answer on the port. */
export async function startServer({
  host,
  entry,
  home,
  env,
  logFile,
  startTimeoutMs,
  answer,
}: ServerOptions): Promise<Server> {
  const log = openLog(logFile);
  const child = fork(host, [entry], {
    cwd: home,
    env: { ...process.env, ...env, CLANKI_HOME: home, LOG_FILE: logFile },
    // Ctrl+C then reaches only this process, which stops the server.
    detached: process.platform !== "win32",
    stdio: ["ignore", log, log, "ipc"],
  });
  closeSync(log);
  const ready = waitUntilReady(child, startTimeoutMs);
  child.on("message", (message) => {
    void ready
      .then(
        () => answer(message),
        () => null,
      )
      .then((reply) => {
        if (reply !== null && child.connected) {
          child.send(reply);
        }
      });
  });

  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  const isRunning = () => child.exitCode === null && child.signalCode === null;
  const stop = () => stopServer(child, exited);

  try {
    await ready;
  } catch (error) {
    await stop();
    throw error;
  }
  return { exited, isRunning, stop };
}

function waitUntilReady(child: ChildProcess, timeoutMs?: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            reject(new Error(`Its server did not answer within ${timeoutMs / 1000} seconds.`));
          }, timeoutMs);
    const settle = (finish: () => void) => {
      clearTimeout(timeout);
      finish();
    };

    child.on("message", (message) => {
      if (message === "ready") {
        settle(resolve);
      }
    });
    child.once("error", (error) => settle(() => reject(error)));
    child.once("exit", (code, signal) => {
      const ending = signal ?? `exit code ${code}`;
      settle(() => reject(new Error(`Its server stopped with ${ending}.`)));
    });
  });
}

async function stopServer(child: ChildProcess, exited: Promise<void>): Promise<void> {
  if (child.connected) {
    child.disconnect();
  }
  const timeout = setTimeout(() => {
    child.kill("SIGKILL");
  }, STOP_TIMEOUT_MS);
  await exited;
  clearTimeout(timeout);
}

function openLog(file: string): number {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  if (existsSync(file)) {
    renameSync(file, file.replace(/\.log$/, ".previous.log"));
  }
  // Whoever starts the server can add to it too.
  return openSync(file, "a", 0o600);
}
