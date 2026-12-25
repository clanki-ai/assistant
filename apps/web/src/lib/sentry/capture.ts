import { captureException } from "@sentry/node";

import { removeStatementValues } from "#/db/errors.ts";
import { isAppError } from "#/lib/errors.ts";
import { log } from "#/lib/log.ts";

export function captureUnexpectedError(error: unknown, context?: Record<string, unknown>): void {
  if (isAppError(error)) {
    return;
  }

  removeStatementValues([error, context]);
  if (context) {
    log.error(error, context);
  } else {
    log.error(error);
  }

  captureException(error, context ? { extra: context } : undefined);
}
