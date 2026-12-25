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
 * elsewhere could send out data in its address.
 */
export function withScriptPolicy(response: Response, nonce: string): Response {
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    return response;
  }
  const policy = [
    `script-src 'self' 'nonce-${nonce}'`,
    // Sentry compresses its recordings in one.
    "worker-src 'self' blob:",
    "img-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
  ];
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", policy.join("; "));
  const { status, statusText } = response;
  return new Response(response.body, { status, statusText, headers });
}
