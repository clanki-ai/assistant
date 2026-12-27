import { hash } from "node:crypto";

import { APP_FRAME_PATH, createAppFrame } from "@clanki/contracts/apps/frame";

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
      // Or the page of an app could go to another address, with the data of the user in it.
      "frame-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
    ];
    headers.set("Content-Security-Policy", policy.join("; "));
  }
  const { status, statusText } = response;
  return new Response(response.body, { status, statusText, headers });
}

/**
 * The one page that does not get the policy above, because it has a stricter one of its own. Only for
 * a frame: in a tab, nothing would keep the page of an app from going to another address.
 */
export function answerAppFrame(request: Request): Response | null {
  if (new URL(request.url).pathname !== APP_FRAME_PATH) {
    return null;
  }
  // Browsers leave it out when the address of Clanki has no encryption, except on this computer.
  return request.headers.get("sec-fetch-dest") === "iframe"
    ? createAppFrame()
    : new Response("Apps only open inside Clanki, over HTTPS or on the computer that runs it.", {
        status: 403,
        headers: { "cache-control": "no-store" },
      });
}
