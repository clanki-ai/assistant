import { fork, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { loadCheckoutHome } from "@clanki/home";

import { parseEnvironment } from "../src/environment.ts";
import { loadOrPickPort } from "../src/port.ts";
import { getOrigin, serverEnvironment } from "../src/server.ts";
import { devServer } from "../src/server-location.ts";
import { appDirectory, getElectronPath } from "./electron.ts";

/**
 * Starts the desktop app from source: `start.ts [--dev-server] [--hidden] [Electron switches]`.
 * With `--dev-server` it shows a development server with hot reload instead of the built app.
 */
const options = new Set(process.argv.slice(2));
const useDevServer = options.delete("--dev-server");
const hidden = options.delete("--hidden");

loadCheckoutHome();
const { home, profile } = readEnvironment();
console.info(`Clanki home: ${home}`);

const DEV_SERVER_TIMEOUT_MS = 60_000;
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

async function startDevServer(): Promise<string> {
  const profileDirectory = profile ?? home;
  mkdirSync(profileDirectory, { recursive: true, mode: 0o700 });
  const port = await loadOrPickPort(join(profileDirectory, "server-port"));
  const origin = getOrigin(port);

  // Vite allows one development server per checkout. This one runs next to `pnpm dev`.
  const host = join(appDirectory, "src/server-host.ts");
  const server = fork(host, [...devServer.command, "--bypass-lock"], {
    cwd: devServer.cwd,
    env: { ...process.env, ...serverEnvironment(home, port) },
    stdio: "inherit",
  });
  children.push(server);
  // Another program could take its port, and would then get the session of the window.
  server.once("exit", stopChildren);

  const deadline = Date.now() + DEV_SERVER_TIMEOUT_MS;
  while (Date.now() < deadline && server.exitCode === null) {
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
  throw new Error("The development server did not start.");
}

function stopChildren(): void {
  for (const child of children) {
    child.kill("SIGTERM");
  }
}
process.on("SIGINT", stopChildren);
process.on("SIGTERM", stopChildren);

const devServerUrl = useDevServer ? await startDevServer() : undefined;
const electron = spawn(getElectronPath(hidden), [appDirectory, ...options], {
  env: {
    ...process.env,
    ...(devServerUrl ? { CLANKI_DESKTOP_DEV_SERVER: devServerUrl } : {}),
    ...(hidden ? { CLANKI_DESKTOP_HIDDEN: "1", CLANKI_DESKTOP_LAUNCHER: String(process.pid) } : {}),
  },
  stdio: "inherit",
});
children.push(electron);
electron.once("exit", (code) => {
  stopChildren();
  process.exitCode = code ?? 1;
});
