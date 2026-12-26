export type PairingLink = {
  /** Where the server is, such as `https://mac.example.ts.net`. */
  origin: string;
  /** Opens one session. */
  token: string;
};

const TOKEN = /^#([\w-]{22}\.[\w-]{43})$/;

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

/** Reads a link that was scanned or pasted. Or else tells the user what is wrong with it. */
export function parsePairingLink(text: string): PairingLink | Error {
  const url = URL.parse(text.trim());
  const token = TOKEN.exec(url?.hash ?? "")?.[1];
  if (!url || !token || url.pathname !== "/connect" || url.username || url.password) {
    return new Error(
      "This is not a link that connects a phone. Get one in the desktop app, under Settings, Account.",
    );
  }
  if (!isEncrypted(url)) {
    return new Error("This link is not secure. Clanki only connects to an address with https://.");
  }
  return { origin: url.origin, token };
}
