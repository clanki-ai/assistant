import { expect, it } from "vite-plus/test";

import { answerAppFrame, withPagePolicy } from "./script-policy.ts";

it("limits the scripts of every page, also one that reports an error", () => {
  const page = Response.json(null, { status: 500, headers: { "content-type": "text/html" } });
  const limited = withPagePolicy(page, ["alert(1)"]);
  expect(limited.status).toBe(500);
  const policy = limited.headers.get("content-security-policy");
  // From `printf 'alert(1)' | openssl dgst -sha256 -binary | base64`.
  expect(policy).toContain(
    "script-src 'self' 'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI=';",
  );
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("frame-src 'self'");
});

const ask = (path: string, headers = {}) =>
  answerAppFrame(new Request(`http://127.0.0.1:3000${path}`, { headers }));

it("gives the page of an app an origin of its own, and only to a frame", () => {
  expect(ask("/apps")).toBeNull();
  expect(ask("/app-frame")?.status).toBe(403);
  expect(ask("/app-frame", { "sec-fetch-dest": "document" })?.status).toBe(403);
  const frame = ask("/app-frame", { "sec-fetch-dest": "iframe" });
  expect(frame?.status).toBe(200);
  expect(frame?.headers.get("content-security-policy")).toMatch(
    /^sandbox allow-scripts; default-src 'none';/,
  );
});
