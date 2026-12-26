import { useEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";
import * as Sentry from "@sentry/react";
import {
  feedbackIntegration,
  replayIntegration,
  tanstackRouterBrowserTracingIntegration,
} from "@sentry/react";

import { getSentryClientOptions } from "#/lib/sentry/config.ts";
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

    Sentry.init({
      ...getSentryClientOptions(),
      integrations: [
        tanstackRouterBrowserTracingIntegration(router),
        replayIntegration({
          networkDetailAllowUrls: [origin, /\/api\//],
          networkDetailDenyUrls: [/\/api\/session/],
          networkCaptureBodies: true,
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
