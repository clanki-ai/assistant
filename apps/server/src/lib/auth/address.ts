import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import { renderUnicodeCompact } from "uqr";

import { getConfig, type AppConfig } from "#/config/index.ts";
import { phoneAddressSchema } from "@clanki/contracts/api/devices";
import { parseOrNull } from "@clanki/contracts/parse";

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
export const showWayIn = Effect.gen(function* () {
  const text = process.stdout.isTTY
    ? describeLink((yield* createOneTimeLink(getConfig().auth.baseUrl)).href)
    : "To open it in a browser, get a link with `pnpm clanki link`.\n";
  process.stdout.write(text);
});

export function describeLink(link: string): string {
  // Only an address that a phone can open.
  const code = parseOrNull(phoneAddressSchema, new URL(link).origin)
    ? `\n${renderUnicodeCompact(link)}\n`
    : "";
  return `\nOpen Clanki in your browser. This link works once, for ${LINK_LIFETIME_MINUTES} minutes:\n\n  ${link}\n${code}\n`;
}
