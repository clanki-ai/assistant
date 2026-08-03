import { describe, expect, it } from "vitest";

import { AppError } from "#/lib/errors.ts";
import { isD1TransientError, isSyncAlreadyRunningError, isTransientSyncFailure } from "./errors.ts";

describe("isTransientSyncFailure", () => {
  it("treats Gmail 5xx fetch errors as transient", () => {
    expect(isTransientSyncFailure(new Error("Gmail request failed with status 503"))).toBe(true);
  });

  it("treats token refresh outages as transient", () => {
    expect(
      isTransientSyncFailure(
        new AppError("Failed to refresh Google access token", "gmail_token_refresh_failed", 502),
      ),
    ).toBe(true);
  });

  it("treats invalid_grant token refresh failures as permanent", () => {
    expect(
      isTransientSyncFailure(
        new AppError("Token has been expired or revoked.", "gmail_not_authorized", 409),
      ),
    ).toBe(false);
  });

  it("treats revoked Gmail authorization as permanent", () => {
    expect(
      isTransientSyncFailure(
        new AppError(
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
        new AppError("Integration is not connected", "integration_not_connected", 409),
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

  it("detects drizzle-wrapped D1 unique constraint failures", () => {
    const constraintError = new Error(
      "D1_ERROR: UNIQUE constraint failed: integration_sync_runs.integration_id: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)",
    );
    const drizzleError = new Error(
      'Failed query: insert into "integration_sync_runs" ("id", "integration_id", "status") values (null, ?, ?, null)',
      { cause: constraintError },
    );

    expect(isSyncAlreadyRunningError(drizzleError)).toBe(true);
  });

  it("detects drizzle-wrapped D1 unique constraint failures on sync run completion", () => {
    const constraintError = new Error(
      "D1_ERROR: UNIQUE constraint failed: integration_sync_runs.integration_id: integration_sync_runs_one_running",
    );
    const drizzleError = new Error(
      'Failed query: update "integration_sync_runs" set "status" = ?, "finished_at" = ?, "stats" = ?, "cursor_after" = ? where "integration_sync_runs"."id" = ? returning "id"',
      { cause: constraintError },
    );

    expect(isSyncAlreadyRunningError(drizzleError)).toBe(true);
  });

  it("returns false for unrelated errors", () => {
    expect(isSyncAlreadyRunningError(new Error("Gmail request failed with status 503"))).toBe(
      false,
    );
  });
});

describe("isD1TransientError", () => {
  it("detects SQLITE_BUSY in the error cause chain", () => {
    const cause = new Error("D1_ERROR: SQLITE_BUSY: database is locked");
    const drizzleError = new Error(
      'Failed query: update "integration_sync_runs" set "status" = ? where "integration_sync_runs"."id" = ?',
      { cause },
    );

    expect(isD1TransientError(drizzleError)).toBe(true);
  });

  it("does not treat unique constraint failures as transient", () => {
    const cause = new Error(
      "D1_ERROR: UNIQUE constraint failed: integration_sync_runs.integration_id: integration_sync_runs_one_running",
    );
    const drizzleError = new Error("Failed query: update ...", { cause });

    expect(isD1TransientError(drizzleError)).toBe(false);
  });

  it("returns false for unrelated errors", () => {
    expect(isD1TransientError(new Error("Gmail request failed with status 503"))).toBe(false);
  });
});
