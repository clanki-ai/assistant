import { expect, it } from "vite-plus/test";

import { withScriptPolicy } from "./script-policy.ts";

it("limits the scripts of every page, also one that reports an error", () => {
  const page = Response.json(null, { status: 500, headers: { "content-type": "text/html" } });
  const limited = withScriptPolicy(page, "abc");
  expect(limited.status).toBe(500);
  expect(limited.headers.get("content-security-policy")).toContain("script-src 'self' 'nonce-abc'");
});
