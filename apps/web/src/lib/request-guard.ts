import type { AppConfig } from "#/config/index.ts";
import { isApiPath, isWebhookPath } from "#/lib/auth-policy.ts";

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Carries the socket address to Better Auth's rate limiter. Always set or removed by the server. */
export const CLIENT_IP_HEADER = "x-clanki-client-ip";

/**
 * Leads `localhost` to the address of this server, without a session or a cookie. A browser that uses
 * that name can reach another program on `[::1]` the next time, and would send it the cookie.
 */
export function redirectFromLocalhost(
  request: Request,
  { auth, port }: Pick<AppConfig, "auth" | "port">,
): Response | null {
  const url = new URL(request.url);
  if (url.hostname !== "localhost" || Number(url.port || 80) !== port) {
    return null;
  }
  const { origin } = new URL(auth.baseUrl);
  if (!READ_ONLY_METHODS.has(request.method) || isApiPath(url.pathname)) {
    return new Response(`Use ${origin} instead of localhost.`, { status: 421 });
  }
  return new Response(null, {
    status: 307,
    headers: { location: `${origin}${url.pathname}${url.search}` },
  });
}

/**
 * Refuses requests that another website could have caused:
 * - An unknown host means a foreign domain was pointed at this server (DNS rebinding).
 * - A write must come from a trusted origin. Without `Origin`, `Sec-Fetch-Site` still
 *   tells when a browser sent it for another site. Other clients send neither.
 *
 * Webhooks are exempt from the origin check, as they verify their own token.
 */
export function rejectUntrustedRequest(
  request: Request,
  trustedOrigins: string[],
): Response | null {
  const url = new URL(request.url);
  if (!trustedOrigins.some((origin) => new URL(origin).host === url.host)) {
    return new Response("Unknown host. Add its origin to TRUSTED_ORIGINS to allow it.", {
      status: 421,
    });
  }

  if (
    !READ_ONLY_METHODS.has(request.method) &&
    !isWebhookPath(url.pathname) &&
    !isFromTrustedSource(request.headers, trustedOrigins)
  ) {
    return new Response("Untrusted origin", { status: 403 });
  }

  return null;
}

function isFromTrustedSource(headers: Headers, trustedOrigins: string[]): boolean {
  const origin = headers.get("origin");
  if (origin !== null) {
    return trustedOrigins.includes(origin);
  }
  const site = headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

/** `ip` is the socket address, or the forwarded one when it comes from a proxy in `TRUST_PROXY`. */
export function setClientIp(request: Request & { ip?: string }): void {
  request.headers.delete(CLIENT_IP_HEADER);
  if (request.ip) {
    request.headers.set(CLIENT_IP_HEADER, request.ip);
  }
}
