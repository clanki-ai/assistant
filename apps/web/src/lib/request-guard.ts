import { isWebhookPath } from "#/lib/auth-policy.ts";

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Carries the socket address to Better Auth's rate limiter. Always set or removed by the server. */
export const CLIENT_IP_HEADER = "x-ontology-client-ip";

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
