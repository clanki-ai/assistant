import * as Sentry from "@sentry/node";
import { z } from "zod";

import type { AppConfig } from "#/config/index.ts";
import { withoutStatementValues } from "@clanki/db/errors";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** What is kept of a request that this server made. */
const requestSchema = z.object({
  url: z.string(),
  "http.method": z.unknown(),
  status_code: z.unknown(),
});

/** Without a DSN nothing is initialised, and capturing errors only logs them. */
export function initServerSentry({
  dsn,
  release,
  environment,
}: Partial<AppConfig["sentry"]>): void {
  if (!dsn || Sentry.isInitialized()) {
    return;
  }

  Sentry.init({
    dsn,
    release,
    environment,
    // Requests carry passwords, keys and sign-in links, which by default all go along with an error.
    integrations: [Sentry.httpIntegration({ maxIncomingRequestBodySize: "none" })],
    beforeSend: (event) => {
      const { method, url } = event.request ?? {};
      // Of an error that Sentry caught itself.
      for (const exception of event.exception?.values ?? []) {
        exception.value &&= withoutStatementValues(exception.value);
      }
      const request = {
        ...(method === undefined ? {} : { method }),
        ...(url === undefined ? {} : { url: url.replace(/[?#].*/s, "") }),
      };
      return { ...event, request };
    },
    beforeBreadcrumb: (breadcrumb) => {
      // The console shows the link that signs in, and may quote mail.
      if (breadcrumb.category === "console") {
        return null;
      }
      const request = requestSchema.safeParse(breadcrumb.data);
      if (!request.success) {
        return breadcrumb;
      }
      // The path of a webhook is often its password.
      const { url, ...data } = request.data;
      return { ...breadcrumb, data: { ...data, url: URL.parse(url)?.origin } };
    },
  });
}

export async function flushServerSentry(): Promise<void> {
  if (Sentry.isInitialized()) {
    await Sentry.flush(STOP_LIMITS.sentry);
  }
}
