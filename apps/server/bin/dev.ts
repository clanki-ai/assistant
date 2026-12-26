#!/usr/bin/env node
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { loadCheckoutHome } from "@clanki/home";
import { fetchNodeHandler } from "srvx/node";
import {
  createServer,
  isRunnableDevEnvironment,
  normalizePath,
  type Connect,
  type Rollup,
  type ViteDevServer,
} from "vite";

import { getConfig } from "../src/config/index.ts";
import type { Site } from "../src/lib/site.ts";
import type * as AppModule from "../src/server.ts";
import { listen } from "./listen.ts";

/**
 * Serves the source with hot reload, of the server too: `pnpm dev`. Vite answers only what gets past
 * the checks of our own server, at the same address.
 */
const repository = join(import.meta.dirname, "../../..");
const web = join(repository, "apps/web");
const entry = join(import.meta.dirname, "../src/server.ts");

const envFile = join(repository, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
loadCheckoutHome();
process.env.NODE_ENV = "development";

let vite: ViteDevServer;

const toGlob = (folder: string) =>
  `${normalizePath(folder).replaceAll(/[\\$^*+?.()[\]{}|!@]/g, String.raw`\$&`)}/**`;

/** Vite only logs an error when it runs inside another server, which leaves an empty 200. */
const answerWithError: Connect.ErrorHandleFunction = (
  error: Rollup.RollupError,
  _request,
  response,
  next,
) => {
  if (!response.headersSent) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
  }
  response.end(stripVTControlCharacters(`${error.message}\n${error.frame ?? ""}`));
  next(error);
};

async function createSite(server: Server): Promise<Site> {
  const { clankiHome, dataDir } = getConfig();
  vite = await createServer({
    root: web,
    configFile: join(web, "vite.config.ts"),
    server: {
      middlewareMode: true,
      ws: { server },
      // Its default lets pages of every other local server read the source.
      cors: false,
      // It sends its pages itself, so they do not get the headers of ours.
      headers: { "X-Frame-Options": "DENY" },
      // In a git worktree they are in the project. Added to the list in `vite.config.ts`.
      fs: { deny: [toGlob(clankiHome), toGlob(dataDir)] },
    },
  });
  // Before the last one, with which Vite logs the error and shows it in the browser.
  vite.middlewares.stack.splice(-1, 0, { route: "", handle: answerWithError });
  return {
    answer: (request) => fetchNodeHandler(vite.middlewares, request),
    inlineScripts: null,
  };
}

async function loadApp(): Promise<typeof AppModule> {
  const { ssr } = vite.environments;
  if (!isRunnableDevEnvironment(ssr)) {
    throw new TypeError("Vite cannot run the code of the server.");
  }
  try {
    return await ssr.runner.import<typeof AppModule>(entry);
  } catch (error) {
    // Such as a typing error, which nothing else reports.
    vite.config.logger.error(error instanceof Error ? String(error.stack) : String(error));
    throw error;
  }
}

await listen({ loadApp, createSite });
