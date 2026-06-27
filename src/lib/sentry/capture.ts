import { captureException } from "@sentry/cloudflare";

import { isAppError } from "#/lib/errors.ts";

export function captureUnexpectedError(error: unknown, context?: Record<string, unknown>): void {
  if (isAppError(error)) {
    return;
  }

  if (context) {
    console.error(error, context);
  } else {
    console.error(error);
  }

  captureException(error, context ? { extra: context } : undefined);
}
