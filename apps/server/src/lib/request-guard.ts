import type { AppConfig } from "#/config/index.ts";
import { isApiPath } from "#/lib/auth-policy.ts";

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Always set or removed by the server, because the rate limiter of `/api/session` trusts it. For a
 * request through Connect, it has the device that the relay let through.
 */
export const CLIENT_IP_HEADER = "x-clanki-client-ip";

/** On `localhost`, a browser could later send the cookie to another program on `[::1]`. */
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
 * An unknown host means that a foreign domain was pointed at this server (DNS rebinding). Without
 * `Origin`, `Sec-Fetch-Site` still tells when a browser sent a write for another site.
 */
export function rejectUntrustedRequest(
  request: Request,
  trustedOrigins: string[],
): Response | null {
  const url = new URL(request.url);
  if (!trustedOrigins.some((origin) => new URL(origin).host === url.host)) {
    return new Response(
      "Clanki does not know this address. Open the one that Clanki shows. If you set up this one yourself, add it to TRUSTED_ORIGINS.",
      {
        status: 421,
      },
    );
  }

  if (
    !READ_ONLY_METHODS.has(request.method) &&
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

export function setClientIp({ headers }: Request, ip: string | undefined): void {
  headers.delete(CLIENT_IP_HEADER);
  if (ip) {
    headers.set(CLIENT_IP_HEADER, ip);
  }
}
