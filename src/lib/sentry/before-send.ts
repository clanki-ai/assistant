import type { ErrorEvent, EventHint } from "@sentry/react";

import { isTransientFetchError } from "#/lib/transient-fetch-error.ts";

export function shouldDropSentryEvent(hint: EventHint): boolean {
  return import.meta.env.DEV && isTransientFetchError(hint.originalException);
}

export function beforeSend(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  return shouldDropSentryEvent(hint) ? null : event;
}
