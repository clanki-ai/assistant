import { expect, it } from "vite-plus/test";

import { withPagePolicy } from "./script-policy.ts";

it("limits the scripts of every page, also one that reports an error", () => {
  const page = Response.json(null, { status: 500, headers: { "content-type": "text/html" } });
  const limited = withPagePolicy(page, "abc");
  expect(limited.status).toBe(500);
  const policy = limited.headers.get("content-security-policy");
  expect(policy).toContain("script-src 'self' 'nonce-abc'");
  expect(policy).toContain("frame-ancestors 'none'");
});
