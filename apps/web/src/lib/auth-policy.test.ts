import { describe, expect, it } from "vite-plus/test";

import { isProtectedApiPath } from "#/lib/auth-policy.ts";

describe("isProtectedApiPath", () => {
  it("protects the API routes of the app", () => {
    expect(isProtectedApiPath("/api/entities")).toBe(true);
    expect(isProtectedApiPath("/api/chat")).toBe(true);
    expect(isProtectedApiPath("/api/links")).toBe(true);
  });

  it("allows Better Auth routes", () => {
    expect(isProtectedApiPath("/api/auth/sign-in/social")).toBe(false);
    expect(isProtectedApiPath("/api/auth/get-session")).toBe(false);
  });

  it("allows Gmail Pub/Sub push webhooks", () => {
    expect(isProtectedApiPath("/api/integrations/gmail/push")).toBe(false);
  });

  it("allows what the login page needs", () => {
    expect(isProtectedApiPath("/api/sign-in-options")).toBe(false);
  });

  it.each([
    "/API/entities",
    "/api//entities",
    "/api/entities/",
    "/%61pi/entities",
    "/%2561pi/entities",
    "/api%2Fentities",
    "/api\\entities",
    "/api",
    "/api/authentication",
    "/api/integrations/gmail%2Fpush",
    "/api/integrations/gmail/auth",
    "/api/sign-in-options/more",
    "/api/not-a-route",
  ])("protects %s", (pathname) => {
    expect(isProtectedApiPath(pathname)).toBe(true);
  });

  it("ignores non-API routes", () => {
    expect(isProtectedApiPath("/")).toBe(false);
    expect(isProtectedApiPath("/login")).toBe(false);
    expect(isProtectedApiPath("/entities")).toBe(false);
  });
});
