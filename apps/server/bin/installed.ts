/** What an installed server runs. Its build puts this in a bundle, next to the web app. */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { createBuiltSite } from "../src/lib/site.ts";
import * as app from "../src/server.ts";
import { listen } from "./listen.ts";

// The launcher starts it in the data folder.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
// Of whoever built it. What the owner has in `.env` wins.
process.loadEnvFile(join(import.meta.dirname, "../release.env"));
process.env.NODE_ENV ??= "production";

await listen({
  loadApp: () => Promise.resolve(app),
  createSite: () => createBuiltSite(join(import.meta.dirname, "../web")),
});
