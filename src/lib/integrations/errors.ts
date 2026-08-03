import { isAppError } from "#/lib/errors.ts";

const PERMANENT_SYNC_FAILURE_CODES = new Set(["integration_not_connected", "gmail_not_authorized"]);

export function isTransientSyncFailure(error: unknown): boolean {
  if (isAppError(error)) {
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

function matchesSyncAlreadyRunningMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("integration_sync_runs_one_running") ||
    normalized.includes("unique constraint failed") ||
    normalized.includes("sqlite_constraint")
  );
}

function matchesD1TransientMessage(message: string): boolean {
  const normalized = message.toLowerCase();

  if (matchesSyncAlreadyRunningMessage(message)) {
    return false;
  }

  return (
    normalized.includes("sqlite_busy") ||
    normalized.includes("database is locked") ||
    normalized.includes("currently processing")
  );
}

export function isSyncAlreadyRunningError(error: unknown): boolean {
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (matchesSyncAlreadyRunningMessage(current.message)) {
      return true;
    }
    current = current.cause;
  }

  return false;
}

export function isD1TransientError(error: unknown): boolean {
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (matchesD1TransientMessage(current.message)) {
      return true;
    }
    current = current.cause;
  }

  return false;
}
