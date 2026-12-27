import type { Server } from "#/lib/server-name.ts";

export type PairingLink = {
  server: Server;
  /** Opens one session. */
  token: string;
};

const TOKEN = /^#([\w-]{22}\.[\w-]{43})$/;
const CONNECT_TOKENS = /^#([\w-]{43})\.([\w-]{22}\.[\w-]{43})$/;
const BYTES_32 = /^[\w-]{43}$/;

function isEncrypted(url: URL): boolean {
  if (url.protocol === "https:") {
    return true;
  }
  // Metro leaves this out of a release build, because `__DEV__` is false there.
  if (__DEV__) {
    return url.protocol === "http:" && url.hostname === "127.0.0.1";
  }
  return false;
}

/** `clanki://connect?relay=<host>&server=<ID>&key=<public key>#<device token>.<one-time token>` */
function parseConnectLink({ searchParams, hash }: URL): PairingLink | null {
  const relay = searchParams.get("relay") ?? "";
  const serverId = searchParams.get("server") ?? "";
  const serverKey = searchParams.get("key") ?? "";
  const [, deviceToken, token] = CONNECT_TOKENS.exec(hash) ?? [];
  if (
    !deviceToken ||
    !token ||
    !BYTES_32.test(serverId) ||
    !BYTES_32.test(serverKey) ||
    // Only a host, and nothing that changes the rest of the address.
    URL.parse(`https://${relay}`)?.host !== relay
  ) {
    return null;
  }
  return { server: { type: "relay", relay, serverId, serverKey, deviceToken, token: null }, token };
}

export function parsePairingLink(text: string): PairingLink | Error {
  const url = URL.parse(text.trim());
  const connectLink =
    url?.protocol === "clanki:" && url.host === "connect" ? parseConnectLink(url) : null;
  if (connectLink) {
    return connectLink;
  }
  const token = TOKEN.exec(url?.hash ?? "")?.[1];
  if (!url || !token || url.pathname !== "/connect" || url.username || url.password) {
    return new Error(
      "This is not a link that connects a phone. Get one in the desktop app, under Settings, Account.",
    );
  }
  if (!isEncrypted(url)) {
    return new Error("This link is not secure. Clanki only connects to an address with https://.");
  }
  return { server: { type: "token", origin: url.origin, token: null }, token };
}
