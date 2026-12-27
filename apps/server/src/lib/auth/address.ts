import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import { renderUnicodeCompact } from "uqr";

import { getConfig, type AppConfig } from "#/config/index.ts";

import {
  createOneTimeLink,
  LINK_LIFETIME_MINUTES,
  PAIRING_LINK_LIFETIME_MINUTES,
} from "./links.ts";

const FILE = "server-address";
/** Other devices cannot open these over HTTPS. */
const LOCAL_NAME = /^(?:[\d.]+|\[.*\]|[^.]+\.?|.+\.localhost\.?)$/;

export function saveServerAddress({ dataDir, auth }: AppConfig): void {
  writeFileSync(join(dataDir, FILE), `${auth.baseUrl}\n`, { mode: 0o600 });
}

export function readServerAddress(dataDir: string): string | null {
  const file = join(dataDir, FILE);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

/** Not with `console`, of which Sentry keeps the last messages. No link when it goes to a file. */
export const showWayIn = Effect.gen(function* () {
  const text = process.stdout.isTTY
    ? describeLink((yield* createOneTimeLink(getConfig().auth.baseUrl)).href)
    : "To open it in a browser, get a link with `pnpm clanki link`.\n";
  process.stdout.write(text);
});

export function describeLink(link: string): string {
  if (link.startsWith("clanki:")) {
    return `\nOpen this link with the Clanki app on another device. It works once, for ${PAIRING_LINK_LIFETIME_MINUTES} minutes:\n\n  ${link}\n\n${renderUnicodeCompact(link)}\n\n`;
  }
  const { protocol, hostname } = new URL(link);
  const code =
    protocol === "https:" && !LOCAL_NAME.test(hostname) ? `\n${renderUnicodeCompact(link)}\n` : "";
  return `\nOpen Clanki in your browser. This link works once, for ${LINK_LIFETIME_MINUTES} minutes:\n\n  ${link}\n${code}\n`;
}
