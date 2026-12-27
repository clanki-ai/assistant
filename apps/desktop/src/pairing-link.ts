import type { PairingLink } from "@clanki/client/pairing-link";

export function isConnectLink(text: string): boolean {
  const url = URL.parse(text);
  return url?.protocol === "clanki:" && url.host === "connect";
}

/** How Windows and Linux pass on a link that opens the app. */
export const findLink = (args: string[]) => args.find((argument) => isConnectLink(argument));

export const describeServer = ({ server }: PairingLink) =>
  server.type === "token"
    ? new URL(server.origin).host
    : `a computer that is reached through ${server.relay}`;
