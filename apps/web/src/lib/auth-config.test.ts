import { describe, expect, it } from "vite-plus/test";

import { isSafeRelativePath, resolvePostLoginPath } from "#/lib/auth-config.ts";

describe("post-login redirects", () => {
  it("keeps paths within the app", () => {
    expect(resolvePostLoginPath("/entities?sort=name#top")).toBe("/entities?sort=name#top");
    expect(resolvePostLoginPath("/")).toBe("/");
    expect(resolvePostLoginPath(undefined)).toBe("/");
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "https://evil.com/",
    "javascript:alert(1)",
    "/api/entities",
    "/entities/../api/chat",
    "/entities/..//evil.com",
  ])("rejects %j", (target) => {
    expect(isSafeRelativePath(target)).toBe(false);
    expect(resolvePostLoginPath(target)).toBe("/");
  });
});
