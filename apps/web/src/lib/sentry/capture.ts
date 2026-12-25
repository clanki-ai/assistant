import { captureException } from "@sentry/node";

import { removeStatementValues } from "#/db/errors.ts";
import { isAppError } from "#/lib/errors.ts";

export function captureUnexpectedError(error: unknown, context?: Record<string, unknown>): void {
  if (isAppError(error)) {
    return;
  }

  removeStatementValues([error, context]);
  if (context) {
    console.error(error, context);
  } else {
    console.error(error);
  }

  captureException(error, context ? { extra: context } : undefined);
}
