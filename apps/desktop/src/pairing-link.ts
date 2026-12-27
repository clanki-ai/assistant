import type { Connection } from "@clanki/client/platform";

export type PairingLink = {
  server: Exclude<Connection, { type: "cookie" }>;
  /** Opens one session. */
  token: string;
};

const TOKEN = /^#([\w-]{22}\.[\w-]{43})$/;
const CONNECT_TOKENS = /^#([\w-]{43})\.([\w-]{22}\.[\w-]{43})$/;
const BYTES_32 = /^[\w-]{43}$/;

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

export function isConnectLink(text: string): boolean {
  const url = URL.parse(text);
  return url?.protocol === "clanki:" && url.host === "connect";
}

/** How Windows and Linux pass on a link that opens the app. */
export const findLink = (args: string[]) => args.find((argument) => isConnectLink(argument));

/** `allowLocal` also takes `http://127.0.0.1`, for development. */
export function parsePairingLink(text: string, allowLocal: boolean): PairingLink | Error {
  const url = URL.parse(text.trim());
  const connectLink = url && isConnectLink(url.href) ? parseConnectLink(url) : null;
  if (connectLink) {
    return connectLink;
  }
  const token = TOKEN.exec(url?.hash ?? "")?.[1];
  if (!url || !token || url.pathname !== "/connect" || url.username || url.password) {
    return new Error(
      "This is not a link that connects a computer. On the computer that runs Clanki, open Settings and choose “Connect a phone or another computer” under Account.",
    );
  }
  const isLocal = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(allowLocal && isLocal)) {
    return new Error("This link is not secure. Clanki only connects to an address with https://.");
  }
  return { server: { type: "token", origin: url.origin, token: null }, token };
}

export const describeServer = ({ server }: PairingLink) =>
  server.type === "token"
    ? new URL(server.origin).host
    : `a computer that is reached through ${server.relay}`;
