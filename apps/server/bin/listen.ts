import { Server } from "node:http";

import { serve } from "srvx";

import { getConfig } from "../src/config/index.ts";
import { claimLoopback, createDrain } from "../src/lib/http-server.ts";
import type { Site } from "../src/lib/site.ts";
import { STOP_LIMITS } from "../src/lib/stop-limits.ts";
import type * as AppModule from "../src/server.ts";

type App = Pick<
  typeof AppModule,
  "answer" | "printWayIn" | "startRuntime" | "stopRuntime" | "stopTailscaleRetries"
>;

type Options = {
  /** Called for every request, so that development can answer with the newest code. */
  loadApp: () => Promise<App>;
  createSite: (server: Server) => Site | Promise<Site>;
};

function exitWithError(error: unknown): never {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

/** Runs the server until it is asked to stop. Resolves once it listens. */
export async function listen({ loadApp, createSite }: Options): Promise<void> {
  const { host, port, trustProxy, auth, dataDir } = getConfig();
  const server = serve({
    // oxlint-disable-next-line eslint/no-use-before-define -- both need the server, which gets requests later
    fetch: async (request) => refuse() ?? (await loadApp()).answer(request, site),
    hostname: host,
    port,
    trustProxy,
    // Handled below, so background jobs are stopped in the same go.
    gracefulShutdown: false,
    silent: true,
    manual: true,
  });
  const httpServer = server.node?.server;
  if (!(httpServer instanceof Server)) {
    throw new TypeError("The server does not use HTTP/1.1.");
  }
  const { refuse, drain } = createDrain(httpServer);

  const site = await createSite(httpServer);
  const app = await loadApp();
  await app.startRuntime().catch(exitWithError);
  try {
    await server.serve();
    await claimLoopback(httpServer, { host, port });
  } catch (error) {
    await app.stopRuntime();
    exitWithError(error);
  }
  console.info(`Clanki is running at ${auth.baseUrl} (data in ${dataDir})`);
  await app.printWayIn();

  let stopping = false;
  async function shutdown() {
    if (stopping) {
      process.exit(1);
    }
    stopping = true;
    setTimeout(() => {
      console.warn("Clanki stops, although not everything has ended.");
      process.exit(0);
    }, STOP_LIMITS.everything);
    // They ask the desktop app, which can be gone while the open requests finish.
    await (await loadApp()).stopTailscaleRetries();

    // The port stays taken until the process has ended. Whoever had it could get the local secret.
    await drain();
    await (await loadApp()).stopRuntime();
    process.exit(0);
  }
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
