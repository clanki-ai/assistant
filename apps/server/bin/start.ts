#!/usr/bin/env node
import { existsSync } from "node:fs";
import { join } from "node:path";

import { loadCheckoutHome } from "@clanki/home";

import { createBuiltSite } from "../src/lib/site.ts";
import * as app from "../src/server.ts";
import { listen } from "./listen.ts";

const build = join(import.meta.dirname, "../../web/dist");

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
loadCheckoutHome();
process.env.NODE_ENV ??= "production";

if (!existsSync(join(build, "index.html"))) {
  console.error("No build found. Run `pnpm build` first.");
  process.exit(1);
}

await listen({ loadApp: () => Promise.resolve(app), createSite: () => createBuiltSite(build) });

// Only for the spike of Effect workflows, never merged.
if (process.env.CLANKI_WORKFLOW_SPIKE) {
  const { runSpikeInServer } = await import("../../../packages/engine/spike/in-server.ts");
  runSpikeInServer(process.env.CLANKI_WORKFLOW_SPIKE).catch(console.error);
}
