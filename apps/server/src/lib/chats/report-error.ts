import * as Effect from "effect/Effect";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const report = (error: unknown) =>
  Effect.sync(() => captureUnexpectedError(error, { source: "chat" }));
