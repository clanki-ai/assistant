import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { getConfig, type AppConfig } from "#/config/index.ts";
import { getDb } from "#/db/index.ts";

import { createOneTimeLink, LINK_LIFETIME_MINUTES } from "./links.ts";

const FILE = "server-address";

/** Lets `pnpm clanki link` know the address, which with portless only the server is told. */
export function saveServerAddress({ dataDir, auth }: AppConfig): void {
  writeFileSync(join(dataDir, FILE), `${auth.baseUrl}\n`, { mode: 0o600 });
}

/** Null when no server has used this data folder yet. */
export function readServerAddress(dataDir: string): string | null {
  const file = join(dataDir, FILE);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

/**
 * Tells how to open the app in a browser. Without a terminal the output probably goes to a file, so
 * it has no link. It is not sent to `console`, of which Sentry keeps the last messages.
 */
export async function printWayIn(): Promise<void> {
  process.stdout.write(
    process.stdout.isTTY
      ? describeLink(await createOneTimeLink(getDb(), getConfig().auth.baseUrl))
      : "To open it in a browser, get a link with `pnpm clanki link`.\n",
  );
}

export function describeLink(link: string): string {
  return `\nOpen Clanki in your browser. This link works once, for ${LINK_LIFETIME_MINUTES} minutes:\n\n  ${link}\n\n`;
}
