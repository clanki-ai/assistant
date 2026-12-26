import * as Sentry from "@sentry/node";
import * as Schema from "effect/Schema";

import type { AppConfig } from "#/config/index.ts";
import { parseOrNull } from "@clanki/contracts/parse";
import { withoutStatementValues } from "@clanki/db/errors";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** What is kept of a request that this server made. */
const requestSchema = Schema.Struct({
  url: Schema.String,
  "http.method": Schema.Unknown,
  status_code: Schema.Unknown,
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
      const request = parseOrNull(requestSchema, breadcrumb.data);
      if (!request) {
        return breadcrumb;
      }
      // The path of a webhook is often its password.
      const { url, ...data } = request;
      return { ...breadcrumb, data: { ...data, url: URL.parse(url)?.origin } };
    },
  });
}

export async function flushServerSentry(): Promise<void> {
  if (Sentry.isInitialized()) {
    await Sentry.flush(STOP_LIMITS.sentry);
  }
}
