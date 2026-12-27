/** What the installed desktop app runs. Its build puts this in a bundle, next to the web app. */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { createBuiltSite } from "../src/lib/site.ts";
import * as app from "../src/server.ts";
import { listen } from "./listen.ts";

// The app starts it in the data folder.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
process.env.NODE_ENV ??= "production";

await listen({
  loadApp: () => Promise.resolve(app),
  createSite: () => createBuiltSite(join(import.meta.dirname, "../web")),
});
