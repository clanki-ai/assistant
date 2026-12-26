import { expect, it } from "vite-plus/test";

import { withPagePolicy } from "./script-policy.ts";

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
});
