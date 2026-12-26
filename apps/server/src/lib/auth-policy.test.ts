import { describe, expect, it } from "vite-plus/test";

import { isProtectedApiPath } from "#/lib/auth-policy.ts";

describe("isProtectedApiPath", () => {
  it("allows what opens a session", () => {
    expect(isProtectedApiPath("/api/session")).toBe(false);
  });

  it.each([
    "/API/entities",
    "/api//entities",
    "/api/entities/",
    "/%61pi/entities",
    "/%2561pi/entities",
    "/api%2Fentities",
    String.raw`/api\entities`,
    "/api",
    "/api/authentication",
    "/api%2Fsession",
    "/api/session/more",
    "/api/sessions",
    "/api/auth/callback/google",
    "/api/not-a-route",
  ])("protects %s", (pathname) => {
    expect(isProtectedApiPath(pathname)).toBe(true);
  });

  it("ignores non-API routes", () => {
    expect(isProtectedApiPath("/")).toBe(false);
    expect(isProtectedApiPath("/connect")).toBe(false);
    expect(isProtectedApiPath("/entities")).toBe(false);
  });
});
