import { describe, expect, it } from "vitest";

import { IntegrationError, isSyncAlreadyRunningError, isTransientSyncFailure } from "./errors.ts";

describe("isTransientSyncFailure", () => {
  it("treats Gmail 5xx fetch errors as transient", () => {
    expect(isTransientSyncFailure(new Error("Gmail request failed with status 503"))).toBe(true);
  });

  it("treats token refresh outages as transient", () => {
    expect(
      isTransientSyncFailure(
        new IntegrationError(
          "Failed to refresh Google access token",
          "gmail_token_refresh_failed",
          502,
        ),
      ),
    ).toBe(true);
  });

  it("treats invalid_grant token refresh failures as permanent", () => {
    expect(
      isTransientSyncFailure(
        new IntegrationError("Token has been expired or revoked.", "gmail_not_authorized", 409),
      ),
    ).toBe(false);
  });

  it("treats revoked Gmail authorization as permanent", () => {
    expect(
      isTransientSyncFailure(
        new IntegrationError(
          "Gmail is not authorized. Grant Gmail access with Google and try again.",
          "gmail_not_authorized",
          409,
        ),
      ),
    ).toBe(false);
  });

  it("treats disconnected integrations as permanent", () => {
    expect(
      isTransientSyncFailure(
        new IntegrationError("Integration is not connected", "integration_not_connected", 409),
      ),
    ).toBe(false);
  });
});

describe("isSyncAlreadyRunningError", () => {
  it("detects the partial unique index name", () => {
    expect(
      isSyncAlreadyRunningError(
        new Error(
          "D1_ERROR: UNIQUE constraint failed: integration_sync_runs.integration_id: integration_sync_runs_one_running",
        ),
      ),
    ).toBe(true);
  });

  it("detects generic sqlite unique constraint failures", () => {
    expect(
      isSyncAlreadyRunningError(new Error("SQLITE_CONSTRAINT: UNIQUE constraint failed")),
    ).toBe(true);
  });

  it("returns false for unrelated errors", () => {
    expect(isSyncAlreadyRunningError(new Error("Gmail request failed with status 503"))).toBe(
      false,
    );
  });
});
