import { hash } from "node:crypto";

/**
 * Untrusted text could bring in a script, or an image that sends out data in its address. A page
 * that shows this one in a frame could steer what the user clicks.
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
