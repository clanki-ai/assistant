import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { renderUnicodeCompact } from "uqr";

import { parseOrNull } from "@clanki/contracts/parse";

import { getConfig, type AppConfig } from "#/config/index.ts";
import { createOneTimeLink } from "#/lib/auth/index.ts";

const FILE = "server-address";
/** Other devices cannot open these over HTTPS. */
const LOCAL_NAME = /^(?:[\d.]+|\[.*\]|[^.]+\.?|.+\.localhost\.?)$/;

const addressSchema = Schema.fromJsonString(
  Schema.Struct({ baseUrl: Schema.String, localOrigin: Schema.String }),
);
export type ServerAddress = typeof addressSchema.Type;

/** Only once it listens. Before that, another program can have the port, and would get the secret. */
export function saveServerAddress({ dataDir, auth }: AppConfig): void {
  const { baseUrl, localOrigin } = auth;
  writeFileSync(join(dataDir, FILE), JSON.stringify({ baseUrl, localOrigin }), { mode: 0o600 });
}

/** Of a previous run, whose port can be someone else's by now. */
export function forgetServerAddress({ dataDir }: AppConfig): void {
  rmSync(join(dataDir, FILE), { force: true });
}

/** Null until the server listens. It says nothing about a server that has stopped. */
export function readServerAddress(dataDir: string): ServerAddress | null {
  const file = join(dataDir, FILE);
  return existsSync(file) ? parseOrNull(addressSchema, readFileSync(file, "utf8")) : null;
}

/** Not with `console`, of which Sentry keeps the last messages. No link when it goes to a file. */
export const showWayIn = Effect.gen(function* () {
  const text = process.stdout.isTTY
    ? describeLink(yield* createOneTimeLink(getConfig().auth.baseUrl))
    : "To open it in a browser, get a link with `clanki link`, or `pnpm clanki link` from source.\n";
  process.stdout.write(text);
});

export function describeLink({ href: link, expiresAt }: { href: string; expiresAt: Date }): string {
  const minutes = Math.round((expiresAt.getTime() - Date.now()) / 60_000);
  if (link.startsWith("clanki:")) {
    return `\nOpen this link with the Clanki app on another device. It works once, for ${minutes} minutes:\n\n  ${link}\n\n${renderUnicodeCompact(link)}\n\n`;
  }
  const { protocol, hostname } = new URL(link);
  const code =
    protocol === "https:" && !LOCAL_NAME.test(hostname) ? `\n${renderUnicodeCompact(link)}\n` : "";
  return `\nOpen Clanki in your browser. This link works once, for ${minutes} minutes:\n\n  ${link}\n${code}\n`;
}
