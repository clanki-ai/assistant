import { parseOrNull } from "@clanki/contracts/parse";
import { spaceNameSchema } from "@clanki/contracts/spaces/types";

import type { Connection } from "./platform.ts";

export type PairingLink = {
  server: Exclude<Connection, { type: "cookie" }>;
  /** Opens one session. */
  token: string;
};

/** For every place that asks for a link. */
export const WHERE_TO_GET_A_LINK =
  "On a device that already uses your Clanki, open Settings, then “Devices with access”. A new Clanki shows a code when you set it up.";

export type PairingLinkProblem = "not-a-link" | "not-secure";

const TOKEN = /^#([\w-]{22}\.[\w-]{43})$/;
const CONNECT_TOKENS = /^#([\w-]{43})\.([\w-]{22}\.[\w-]{43})$/;
const BYTES_32 = /^[\w-]{43}$/;

/**
 * `clanki://connect?relay=<host>&server=<ID>&key=<public key>#<device token>.<one-time token>`, and
 * `&space=<name>` for a guest.
 */
function parseConnectLink({ searchParams, hash }: URL): PairingLink | null {
  const relay = searchParams.get("relay") ?? "";
  const serverId = searchParams.get("server") ?? "";
  const serverKey = searchParams.get("key") ?? "";
  const name = searchParams.get("space");
  const space = name === null ? null : parseOrNull(spaceNameSchema, { name });
  const [, deviceToken, token] = CONNECT_TOKENS.exec(hash) ?? [];
  if (
    !deviceToken ||
    !token ||
    !BYTES_32.test(serverId) ||
    !BYTES_32.test(serverKey) ||
    (name !== null && !space) ||
    // Only a host, and nothing that changes the rest of the address.
    URL.parse(`https://${relay}`)?.host !== relay
  ) {
    return null;
  }
  const address = { relay, serverId, serverKey, deviceToken, ...(space && { space: space.name }) };
  return { server: { type: "relay", ...address, token: null }, token };
}

/** `allowLocal` also takes `http://127.0.0.1`, for development. */
export function parsePairingLink(
  text: string,
  allowLocal: boolean,
): PairingLink | PairingLinkProblem {
  const url = URL.parse(text.trim());
  const connectLink =
    url?.protocol === "clanki:" && url.host === "connect" ? parseConnectLink(url) : null;
  if (connectLink) {
    return connectLink;
  }
  const token = TOKEN.exec(url?.hash ?? "")?.[1];
  if (!url || !token || url.pathname !== "/connect" || url.username || url.password) {
    return "not-a-link";
  }
  const isLocal = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(allowLocal && isLocal)) {
    return "not-secure";
  }
  return { server: { type: "token", origin: url.origin, token: null }, token };
}
