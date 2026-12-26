import type { AnyRouter } from "@tanstack/react-router";
import * as Sentry from "@sentry/react";
import {
  feedbackIntegration,
  replayIntegration,
  tanstackRouterBrowserTracingIntegration,
} from "@sentry/react";

import { withoutQueries } from "#/lib/sentry/addresses.ts";

export function startSentry(router: AnyRouter): void {
  const { PROD, VITE_SENTRY_DSN: dsn, VITE_SENTRY_RELEASE: release } = import.meta.env;
  Sentry.init({
    dsn,
    ...(release ? { release } : {}),
    environment: PROD ? "production" : "development",
    tracesSampleRate: 0.05,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1,
    enableLogs: true,
    transport: withoutQueries(Sentry.makeFetchTransport),
    integrations: [
      tanstackRouterBrowserTracingIntegration(router),
      // Of requests it records only address, status and size. Their bodies carry keys, codes and mail.
      // Not compressed, because the transport has to read it.
      replayIntegration({ useCompression: false }),
      feedbackIntegration({ autoInject: false }),
    ],
  });
}
