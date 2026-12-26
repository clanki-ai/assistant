#!/usr/bin/env node
import { existsSync } from "node:fs";
import { Server } from "node:http";
import { fileURLToPath } from "node:url";

import { migrationsFolder } from "@clanki/db/migrations";
import { loadCheckoutHome } from "@clanki/home";
import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";

/** @param {string} path */
const fromRoot = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
loadCheckoutHome();

const entry = fromRoot("dist/server/server.js");
if (!existsSync(entry)) {
  console.error("No build found. Run `pnpm build` first.");
  process.exit(1);
}

process.env.NODE_ENV ??= "production";
/** @type {typeof import("../src/server.ts")} */
// oxlint-disable-next-line typescript/no-unsafe-assignment -- built file, typed by its source above
const ours = await import(entry);
const { default: app, claimLoopback, createDrain, getConfig } = ours;
const { printWayIn, startRuntime, stopRuntime } = ours;

/** @param {unknown} error */
function exitWithError(error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const { host, port, trustProxy, auth, dataDir } = getConfig();
await startRuntime(migrationsFolder).catch(exitWithError);

const server = serve({
  fetch: (request) => app.fetch(request),
  hostname: host,
  port,
  trustProxy,
  // Handled below, so background jobs are stopped in the same go.
  gracefulShutdown: false,
  silent: true,
  middleware: [
    // oxlint-disable-next-line eslint/no-use-before-define -- it needs the server, which gets requests later
    (_request, next) => refuse() ?? next(),
    staticMiddleware({ dir: fromRoot("dist/client") }),
  ],
});
const httpServer = server.node?.server;
if (!(httpServer instanceof Server)) {
  throw new TypeError("The server does not use HTTP/1.1.");
}
const { refuse, drain } = createDrain(httpServer);

/** @param {unknown} error */
async function giveUp(error) {
  await stopRuntime();
  exitWithError(error);
}
await server.ready().catch(giveUp);
await claimLoopback(httpServer, { host, port }).catch(giveUp);
console.info(`Clanki is running at ${auth.baseUrl} (data in ${dataDir})`);
await printWayIn();

let stopping = false;
async function shutdown() {
  if (stopping) {
    process.exit(1);
  }
  stopping = true;

  // The port stays taken until the process has ended. Whoever had it could get the local secret.
  await drain();
  await stopRuntime();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
