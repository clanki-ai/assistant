import { fork, type ChildProcess, type Serializable } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

import { serverEntry } from "./server-location.ts";

const START_TIMEOUT_MS = 60_000;
/** Longer than `stop-limits.ts` of the server gives everything there. */
const STOP_TIMEOUT_MS = 15_000;
const ERROR_LINES = 12;

export type Server = {
  origin: string;
  /** Resolves when the process ends, whether or not that was asked for. */
  exited: Promise<void>;
  isRunning: () => boolean;
  stop: () => Promise<void>;
};

/**
 * Settings for a server with its data in `home`, reachable only by a window on this machine. The one
 * other address it may answer to is that for phones, which the owner enters or switches on in the window.
 */
export function serverEnvironment(home: string, port: number) {
  return {
    CLANKI_HOME: home,
    DATA_DIR: join(home, "data"),
    // The window's address, and nothing else. Blank counts as set, so `.env` cannot widen it.
    HOST: "127.0.0.1",
    PORT: String(port),
    PUBLIC_URL: getOrigin(port),
    PORTLESS_URL: "",
    TRUSTED_ORIGINS: "",
    TRUST_PROXY: "",
  };
}

export function getOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

type ServerOptions = {
  home: string;
  port: number;
  logFile: string;
  /** Answers what the server asks once it listens, or gives null when the message is not a question. */
  answer: (message: unknown) => Promise<Serializable | null>;
};

/**
 * Starts the server in its own process, with Electron's binary acting as Node, and waits until it
 * listens. Only our own child can say so: another program that answers on the port is not taken for
 * the server, as the child then fails to start.
 */
export async function startServer({ home, port, logFile, answer }: ServerOptions): Promise<Server> {
  const log = openLog(logFile);
  const host = fileURLToPath(new URL("server-host.ts", import.meta.url));
  const child = fork(host, [serverEntry], {
    // The server reads `.env` from here.
    cwd: home,
    env: {
      ...process.env,
      ...serverEnvironment(home, port),
      LOG_FILE: logFile,
      DESKTOP_APP: "1",
      ELECTRON_RUN_AS_NODE: "1",
    },
    // Its own process group, so that Ctrl+C reaches only the app, which then stops the server.
    detached: process.platform !== "win32",
    stdio: ["ignore", log, log, "ipc"],
  });
  closeSync(log);
  const ready = waitUntilReady(child, logFile);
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
  return { origin: getOrigin(port), exited, isRunning, stop };
}

function waitUntilReady(child: ChildProcess, logFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Its server did not answer within ${START_TIMEOUT_MS / 1000} seconds.`));
    }, START_TIMEOUT_MS);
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
      const ending = `Its server stopped with ${signal ?? `exit code ${code}`}.`;
      // The server prints why it cannot start, such as data that another Clanki is using.
      settle(() => reject(new Error(readLastLines(logFile) || ending)));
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

/** Keeps the log of the run before, which is the interesting one after a crash. */
function openLog(file: string): number {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  if (existsSync(file)) {
    renameSync(file, file.replace(/\.log$/, ".previous.log"));
  }
  return openSync(file, "w", 0o600);
}

export function readLastLines(logFile: string): string {
  if (!existsSync(logFile)) {
    return "";
  }
  const text = stripVTControlCharacters(readFileSync(logFile, "utf8")).trim();
  return text.split("\n").slice(-ERROR_LINES).join("\n");
}
