import { describe, expect, it } from "vitest";

import { googleTokenErrorSchema, googleTokenSuccessSchema } from "./schemas.ts";
import { integrationErrorFromGoogleTokenRefresh } from "./token-refresh.ts";

describe("googleTokenSuccessSchema", () => {
  it("accepts a valid token refresh response", () => {
    expect(
      googleTokenSuccessSchema.parse({
        access_token: "ya29.token",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    ).toEqual({
      access_token: "ya29.token",
      expires_in: 3600,
      token_type: "Bearer",
    });
  });

  it("rejects responses without access_token", () => {
    const result = googleTokenSuccessSchema.safeParse({
      expires_in: 3600,
    });

    expect(result.success).toBe(false);
  });

  it("rejects non-object responses", () => {
    expect(googleTokenSuccessSchema.safeParse(null).success).toBe(false);
    expect(googleTokenSuccessSchema.safeParse("token").success).toBe(false);
  });
});

describe("googleTokenErrorSchema", () => {
  it("accepts Google OAuth error payloads", () => {
    const result = googleTokenErrorSchema.safeParse({
      error: "invalid_grant",
      error_description: "Token has been expired or revoked.",
    });

    expect(result.success).toBe(true);
  });

  it("accepts empty objects for non-JSON error bodies", () => {
    expect(googleTokenErrorSchema.safeParse({}).success).toBe(true);
  });

  it("rejects non-object payloads", () => {
    expect(googleTokenErrorSchema.safeParse("error").success).toBe(false);
  });
});

describe("integrationErrorFromGoogleTokenRefresh", () => {
  it("maps invalid_grant to gmail_not_authorized", () => {
    const error = integrationErrorFromGoogleTokenRefresh(400, {
      error: "invalid_grant",
      error_description: "Token has been expired or revoked.",
    });

    expect(error.code).toBe("gmail_not_authorized");
    expect(error.status).toBe(409);
    expect(error.message).toContain("expired or revoked");
  });

  it("maps Google 5xx responses to transient token refresh failures", () => {
    const error = integrationErrorFromGoogleTokenRefresh(503, {
      error: "internal_failure",
    });

    expect(error.code).toBe("gmail_token_refresh_failed");
    expect(error.status).toBe(502);
  });

  it("maps rate limiting to transient token refresh failures", () => {
    const error = integrationErrorFromGoogleTokenRefresh(429, {
      error: "rate_limit_exceeded",
    });

    expect(error.code).toBe("gmail_token_refresh_failed");
    expect(error.status).toBe(502);
  });

  it("maps invalid_client to gmail_not_configured", () => {
    const error = integrationErrorFromGoogleTokenRefresh(401, {
      error: "invalid_client",
      error_description: "The OAuth client was not found.",
    });

    expect(error.code).toBe("gmail_not_configured");
    expect(error.status).toBe(500);
  });
});
