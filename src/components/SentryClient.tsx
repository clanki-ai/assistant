import { useEffect, useRef } from "react";
import { useRouter } from "@tanstack/react-router";
import * as Sentry from "@sentry/react";
import {
  feedbackIntegration,
  replayIntegration,
  tanstackRouterBrowserTracingIntegration,
} from "@sentry/react";

import { authClient } from "#/lib/auth-client.ts";
import { beforeSend } from "#/lib/sentry/before-send.ts";
import { getSentryClientOptions } from "#/lib/sentry/config.ts";
import { registerReportIssueHooks } from "#/lib/sentry/report-issue.ts";

export default function SentryClient() {
  const router = useRouter();
  const initialized = useRef(false);
  const identifiedUserId = useRef<string | null>(null);
  const { data: session } = authClient.useSession();

  useEffect(() => {
    if (initialized.current) {
      return;
    }

    initialized.current = true;
    const origin = window.location.origin;

    Sentry.init({
      ...getSentryClientOptions(),
      beforeSend,
      integrations: [
        tanstackRouterBrowserTracingIntegration(router),
        replayIntegration({
          networkDetailAllowUrls: [origin, /\/api\//],
          networkCaptureBodies: true,
        }),
        feedbackIntegration({
          autoInject: false,
          colorScheme: "system",
          showEmail: true,
          showName: true,
          isEmailRequired: false,
          isNameRequired: false,
          useSentryUser: { email: "email", name: "name" },
        }),
      ],
    });
    registerReportIssueHooks();
  }, [router]);

  useEffect(() => {
    const user = session?.user;

    if (user) {
      if (identifiedUserId.current !== user.id) {
        Sentry.setUser({
          id: user.id,
          email: user.email,
          username: user.name,
        });
        identifiedUserId.current = user.id;
      }

      return;
    }

    if (identifiedUserId.current) {
      Sentry.setUser(null);
      identifiedUserId.current = null;
    }
  }, [session?.user]);

  return null;
}
