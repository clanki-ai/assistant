import { useEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";
import * as Sentry from "@sentry/react";
import {
  feedbackIntegration,
  replayIntegration,
  tanstackRouterBrowserTracingIntegration,
} from "@sentry/react";

import { getSentryClientOptions } from "#/lib/sentry/config.ts";
import { removeLinkTokens } from "#/lib/sentry/link-token.ts";
import { registerReportIssueHooks } from "#/lib/sentry/report-issue.ts";

export default function SentryClient() {
  const router = useRouter();
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) {
      return;
    }

    initialized.current = true;
    const origin = window.location.origin;

    // Errors, traces and what goes with a replay. Breadcrumbs also go into the replay itself.
    Sentry.addEventProcessor(removeLinkTokens);
    Sentry.init({
      beforeBreadcrumb: removeLinkTokens,
      ...getSentryClientOptions(),
      integrations: [
        tanstackRouterBrowserTracingIntegration(router),
        replayIntegration({
          networkDetailAllowUrls: [origin, /\/api\//],
          networkDetailDenyUrls: [/\/api\/session/],
          networkCaptureBodies: true,
          beforeAddRecordingEvent: removeLinkTokens,
        }),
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
