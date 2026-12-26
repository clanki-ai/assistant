/** The server ends sessions, so the cookie only has to last longer. Browsers allow no more. */
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

/**
 * The address the browser used. Behind a proxy that ends HTTPS, such as portless, the request itself
 * says `http:`. Its host is one of the trusted origins, or it would have been refused.
 */
function getPublicOrigin(request: Request, trustedOrigins: string[]): URL {
  const { host, origin } = new URL(request.url);
  return new URL(trustedOrigins.find((trusted) => new URL(trusted).host === host) ?? origin);
}

/** Cookies ignore the port, so over plain HTTP the name has it: servers on localhost would share one. */
function getName(origin: URL): string {
  return origin.protocol === "https:"
    ? "__Host-clanki_session"
    : `clanki_session_${origin.port || "80"}`;
}

/** Empty when there is none, which is the token of no session. */
export function readSessionCookie(request: Request, trustedOrigins: string[]): string {
  const start = `${getName(getPublicOrigin(request, trustedOrigins))}=`;
  const cookies = (request.headers.get("cookie") ?? "").split(";").map((cookie) => cookie.trim());
  return cookies.find((cookie) => cookie.startsWith(start))?.slice(start.length) ?? "";
}

/** The `Set-Cookie` header that stores `token`, or removes the cookie when it is null. */
export function formatSessionCookie(
  request: Request,
  trustedOrigins: string[],
  token: string | null,
): string {
  const origin = getPublicOrigin(request, trustedOrigins);
  return [
    `${getName(origin)}=${token ?? ""}`,
    "Path=/",
    `Max-Age=${token === null ? 0 : MAX_AGE_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(origin.protocol === "https:" ? ["Secure"] : []),
  ].join("; ");
}
