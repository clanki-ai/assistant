/** What `npx clanki` runs. `scripts/build-package.ts` puts it in a bundle, next to the web app. */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { getClankiHome } from "@clanki/home";

import { getConfig } from "../src/config/index.ts";
import { createOneTimeLink } from "../src/lib/auth/links.ts";
import { canOpenBrowser, openBrowser } from "../src/lib/browser.ts";
import { runEffect } from "../src/lib/services.ts";
import { createBuiltSite } from "../src/lib/site.ts";
import * as app from "../src/server.ts";
import { listen } from "./listen.ts";
import { printLink } from "./print-link.ts";

const command = process.argv.slice(2).join(" ");
if (!["", "--no-open", "link", "link --connect"].includes(command)) {
  console.error(`Usage:
  npx clanki                 starts Clanki and opens it in your browser
  npx clanki --no-open       only starts Clanki
  npx clanki link            makes a new link
  npx clanki link --connect  makes a link for a device that uses Connect`);
  process.exit(1);
}

// Not the one of the current folder, which can be that of any project.
const envFile = join(getClankiHome(), ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
process.env.NODE_ENV ??= "production";

if (command.startsWith("link")) {
  await printLink({ isForConnect: command === "link --connect" }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
} else {
  await listen({
    loadApp: () => Promise.resolve(app),
    createSite: () => createBuiltSite(join(import.meta.dirname, "../web")),
    linkCommand: "npx clanki link",
  });
  const { platform, stdout, env } = process;
  if (command !== "--no-open" && canOpenBrowser({ platform, hasTerminal: stdout.isTTY, env })) {
    // Not the link that the terminal shows, which then still works for another browser.
    const { auth, dataDir } = getConfig();
    openBrowser((await runEffect(createOneTimeLink(auth.baseUrl))).href, dataDir);
  }
}
