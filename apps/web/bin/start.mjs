#!/usr/bin/env node
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadCheckoutHome } from "@clanki/home";
import { serve } from "srvx";
import { staticMiddleware } from "srvx/static";

/** @param {string} path */
const fromRoot = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const HTTP_CLOSE_GRACE_MS = 2_000;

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
const { default: app, getConfig, startRuntime, stopRuntime } = await import(entry);

/** @param {unknown} error */
function exitWithError(error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const { host, port, trustProxy, auth, dataDir } = getConfig();
await startRuntime(fromRoot("drizzle")).catch(exitWithError);

const server = serve({
  fetch: (request) => app.fetch(request),
  hostname: host,
  port,
  trustProxy,
  // Handled below, so background jobs are stopped in the same go.
  gracefulShutdown: false,
  silent: true,
  middleware: [staticMiddleware({ dir: fromRoot("dist/client") })],
});
await server.ready().catch(async (error) => {
  await stopRuntime();
  exitWithError(error);
});
console.info(`Clanki is running at ${auth.baseUrl} (data in ${dataDir})`);

let stopping = false;
async function shutdown() {
  if (stopping) {
    process.exit(1);
  }
  stopping = true;

  const closed = server.close();
  await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, HTTP_CLOSE_GRACE_MS))]);
  await stopRuntime();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
