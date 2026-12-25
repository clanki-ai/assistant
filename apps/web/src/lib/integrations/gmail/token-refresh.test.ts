import { describe, expect, it } from "vite-plus/test";

import { integrationErrorFromGoogleTokenRefresh } from "./token-refresh.ts";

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
