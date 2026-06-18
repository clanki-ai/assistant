export class IntegrationError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "IntegrationError";
  }
}

export function isIntegrationError(error: unknown): error is IntegrationError {
  return error instanceof IntegrationError;
}

const PERMANENT_SYNC_FAILURE_CODES = new Set(["integration_not_connected", "gmail_not_authorized"]);

export function isTransientSyncFailure(error: unknown): boolean {
  if (error instanceof IntegrationError) {
    if (PERMANENT_SYNC_FAILURE_CODES.has(error.code)) {
      return false;
    }

    return error.status >= 500 || error.code === "gmail_token_refresh_failed";
  }

  if (error instanceof Error) {
    const statusMatch = error.message.match(/status (\d+)/);
    if (statusMatch) {
      const status = Number.parseInt(statusMatch[1], 10);
      if (!Number.isNaN(status)) {
        return status >= 500 || status === 429;
      }
    }
  }

  return true;
}

export function isSyncAlreadyRunningError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("integration_sync_runs_one_running") ||
    message.includes("unique constraint failed") ||
    message.includes("sqlite_constraint")
  );
}
