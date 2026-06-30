import { describe, expect, it } from "vitest";

import { isProtectedApiPath } from "#/lib/auth-policy.ts";

describe("isProtectedApiPath", () => {
  it("protects ontology API routes", () => {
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

  it("ignores non-API routes", () => {
    expect(isProtectedApiPath("/")).toBe(false);
    expect(isProtectedApiPath("/login")).toBe(false);
    expect(isProtectedApiPath("/entities")).toBe(false);
  });
});
