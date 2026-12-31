import { fork, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { loadCheckoutHome } from "@clanki/home";
import { hostFile } from "@clanki/server-process";

import { parseEnvironment } from "../src/environment.ts";
import { findFreePort } from "../src/port.ts";
import { appDirectory, getElectronPath } from "./electron.ts";

const options = new Set(process.argv.slice(2));
const isDevelopment = options.delete("--dev-server");
const hidden = options.delete("--hidden");

loadCheckoutHome();
const { home, profile } = readEnvironment();
console.info(`Clanki home: ${home}`);

const SERVER_TIMEOUT_MS = 60_000;
const children: ChildProcess[] = [];

function readEnvironment() {
  try {
    const env = hidden ? { ...process.env, CLANKI_DESKTOP_HIDDEN: "1" } : process.env;
    return parseEnvironment(env, false);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return process.exit(1);
  }
}

/** Always the same one, because browser storage, such as the theme, belongs to the address with it. */
async function loadOrPickPort(): Promise<number> {
  const file = join(profile, "server-port");
  if (existsSync(file)) {
    return Number(readFileSync(file, "utf8"));
  }
  const port = await findFreePort();
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  writeFileSync(file, `${port}\n`);
  return port;
}

/** An installed app has the server of `apps/launcher` instead. */
async function startServer(): Promise<string> {
  const port = await loadOrPickPort();
  const origin = `http://127.0.0.1:${port}`;
  const entry = join(appDirectory, "../server/bin", isDevelopment ? "dev.ts" : "start.ts");

  mkdirSync(home, { recursive: true, mode: 0o700 });
  const server = fork(hostFile, [entry], {
    // It reads `.env` from here.
    cwd: home,
    env: {
      ...process.env,
      CLANKI_HOME: home,
      // Only the window's address. Blank counts as set, so `.env` cannot widen it.
      HOST: "127.0.0.1",
      PORT: String(port),
      PUBLIC_URL: origin,
      PORTLESS_URL: "",
      TRUSTED_ORIGINS: "",
      TRUST_PROXY: "",
    },
    stdio: "inherit",
    // Out of reach of Ctrl+C, because a second signal ends it before it is done.
    detached: true,
  });
  children.push(server);
  // Another program could take its port, and would then get the session of the window.
  server.once("exit", stopChildren);

  const deadline = Date.now() + SERVER_TIMEOUT_MS;
  while (Date.now() < deadline && server.exitCode === null && server.signalCode === null) {
    if (
      await fetch(`${origin}/connect`).then(
        (response) => response.ok,
        () => false,
      )
    ) {
      return origin;
    }
    await sleep(200);
  }
  server.kill();
  throw new Error("The server did not start.");
}

let isStopping = false;
function stopChildren(): void {
  if (!isStopping) {
    isStopping = true;
    for (const child of children) {
      child.kill("SIGTERM");
    }
  }
}
process.on("SIGINT", stopChildren);
process.on("SIGTERM", stopChildren);

const isFirstStart = !existsSync(join(home, "data"));
const origin = await startServer();
const electron = spawn(getElectronPath(hidden), [appDirectory, ...options], {
  env: {
    ...process.env,
    CLANKI_DESKTOP_SERVER: origin,
    ...(isDevelopment ? { CLANKI_DESKTOP_DEVELOPMENT: "1" } : {}),
    ...(isFirstStart ? { CLANKI_DESKTOP_FIRST_START: "1" } : {}),
    ...(hidden ? { CLANKI_DESKTOP_HIDDEN: "1", CLANKI_DESKTOP_LAUNCHER: String(process.pid) } : {}),
  },
  stdio: "inherit",
});
children.push(electron);
electron.once("exit", (code) => {
  stopChildren();
  process.exitCode = code ?? 1;
});
