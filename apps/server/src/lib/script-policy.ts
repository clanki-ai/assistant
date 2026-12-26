import { hash } from "node:crypto";

/**
 * Lets only the scripts of this page run, not one that untrusted text brings into it. An image from
 * elsewhere could send out data in its address. No other page may show this one in a frame, where it
 * could steer what the user clicks. When `inlineScripts` is null, only that last rule applies.
 */
export function withPagePolicy(response: Response, inlineScripts: string[] | null): Response {
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("X-Frame-Options", "DENY");
  if (inlineScripts !== null) {
    const hashes = inlineScripts.map((script) => `'sha256-${hash("sha256", script, "base64")}'`);
    const policy = [
      "frame-ancestors 'none'",
      `script-src ${["'self'", ...hashes].join(" ")}`,
      "img-src 'self' data: blob:",
      "object-src 'none'",
      "base-uri 'none'",
    ];
    headers.set("Content-Security-Policy", policy.join("; "));
  }
  const { status, statusText } = response;
  return new Response(response.body, { status, statusText, headers });
}
