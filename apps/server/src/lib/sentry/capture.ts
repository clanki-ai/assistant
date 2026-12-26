import { captureException } from "@sentry/node";

import { removeStatementValues } from "@clanki/db/errors";
import { isAppError } from "@clanki/contracts/errors";
import { log } from "@clanki/contracts/log";

export function captureUnexpectedError(error: unknown, context?: Record<string, unknown>): void {
  if (!isAppError(error)) {
    captureError(error, context);
  }
}

/** Also reports an expected error, for those that mean that something is broken. */
export function captureError(error: unknown, context?: Record<string, unknown>): void {
  removeStatementValues([error, context]);
  if (context) {
    log.error(error, context);
  } else {
    log.error(error);
  }

  captureException(error, context ? { extra: context } : undefined);
}
