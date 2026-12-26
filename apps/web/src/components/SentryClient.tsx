import { useEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";
import * as Sentry from "@sentry/react";
import {
  feedbackIntegration,
  replayIntegration,
  tanstackRouterBrowserTracingIntegration,
} from "@sentry/react";

import { withoutQueries } from "#/lib/sentry/addresses.ts";
import { getSentryClientOptions } from "#/lib/sentry/config.ts";
import { registerReportIssueHooks } from "#/lib/sentry/report-issue.ts";

export function SentryClient() {
  const router = useRouter();
  const initialized = useRef(false);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- starts Sentry once in the browser
  useEffect(() => {
    if (initialized.current) {
      return;
    }

    initialized.current = true;

    Sentry.init({
      ...getSentryClientOptions(),
      transport: withoutQueries(Sentry.makeFetchTransport),
      integrations: [
        tanstackRouterBrowserTracingIntegration(router),
        // Of requests it records only address, status and size. Their bodies carry keys, codes and mail.
        // Not compressed, because the transport has to read it.
        replayIntegration({ useCompression: false }),
        feedbackIntegration({
          autoInject: false,
          colorScheme: "system",
          showEmail: true,
          showName: true,
          isEmailRequired: false,
          isNameRequired: false,
        }),
      ],
    });
    registerReportIssueHooks();
  }, [router]);

  return null;
}
