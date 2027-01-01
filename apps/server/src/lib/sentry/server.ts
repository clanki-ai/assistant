import { homedir } from "node:os";

import * as Sentry from "@sentry/node";
import * as Schema from "effect/Schema";

import type { AppConfig } from "#/config/index.ts";
import { mayReportErrors } from "#/config/settings.ts";
import { parseOrNull } from "@clanki/contracts/parse";
import { withoutStatementValues } from "@clanki/db/errors";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

const requestSchema = Schema.Struct({
  url: Schema.String,
  "http.method": Schema.Unknown,
  status_code: Schema.Unknown,
});

/** The name of the owner is often in the path of their home folder. */
const withoutHome = (text: string) => text.replaceAll(homedir(), "~");

/** Asks each time, so that the choice of the owner counts at once, and for everything that Sentry sends. */
const sendWhenAllowed: typeof Sentry.makeNodeTransport = (options) => {
  const transport = Sentry.makeNodeTransport(options);
  return {
    ...transport,
    send: async (envelope) => (mayReportErrors() ? transport.send(envelope) : {}),
  };
};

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
    transport: sendWhenAllowed,
    // The name of the computer, which is often that of its owner.
    includeServerName: false,
    // Requests carry passwords, keys and sign-in links, which by default all go along with an error.
    integrations: [
      Sentry.httpIntegration({
        maxIncomingRequestBodySize: "none",
        // Counts visits, which is no error.
        trackIncomingRequestsAsSessions: false,
      }),
    ],
    beforeSend: (event) => {
      const { method, url } = event.request ?? {};
      // Of an error that Sentry caught itself.
      for (const exception of event.exception?.values ?? []) {
        exception.value &&= withoutHome(withoutStatementValues(exception.value));
        for (const frame of exception.stacktrace?.frames ?? []) {
          frame.filename &&= withoutHome(frame.filename);
        }
      }
      const request = {
        ...(method === undefined ? {} : { method }),
        // Where the owner runs Clanki is private, and Sentry drops what comes from localhost.
        ...(url === undefined ? {} : { url: url.replaceAll(/^\w+:\/\/[^/?#]*|[?#].*/gs, "") }),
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
  await Sentry.flush(STOP_LIMITS.sentry);
}
