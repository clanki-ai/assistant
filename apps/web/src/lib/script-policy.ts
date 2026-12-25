import { randomBytes } from "node:crypto";

/** Carries the nonce to the router, which puts it on every script. Always set by the server. */
export const SCRIPT_NONCE_HEADER = "x-clanki-script-nonce";

export function setScriptNonce(request: Request): string {
  const nonce = randomBytes(16).toString("base64");
  request.headers.set(SCRIPT_NONCE_HEADER, nonce);
  return nonce;
}

/**
 * Lets only the scripts of this page run, not one that untrusted text brings into it. An image from
 * elsewhere could send out data in its address. No other page may show this one in a frame, where it
 * could steer what the user clicks. Without a nonce, only that last rule applies.
 */
export function withPagePolicy(response: Response, nonce: string | null): Response {
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    return response;
  }
  const policy = [
    "frame-ancestors 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    // Sentry compresses its recordings in one.
    "worker-src 'self' blob:",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
  ];
  const headers = new Headers(response.headers);
  headers.set("X-Frame-Options", "DENY");
  if (nonce !== null) {
    headers.set("Content-Security-Policy", policy.join("; "));
  }
  const { status, statusText } = response;
  return new Response(response.body, { status, statusText, headers });
}
