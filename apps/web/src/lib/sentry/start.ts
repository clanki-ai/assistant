import * as Sentry from "@sentry/react";

import { sendErrorReport } from "@clanki/client/data/error-reports";
import { client } from "#/lib/client.ts";
import { withCleanAddresses } from "#/lib/sentry/addresses.ts";

/** To our own server, because the page may reach no other. It passes them on while the owner allows it. */
const sendToServer: typeof Sentry.makeFetchTransport = (options) =>
  Sentry.createTransport(options, ({ body }) =>
    client
      .run(sendErrorReport(typeof body === "string" ? body : new TextDecoder().decode(body)))
      .then(
        () => ({}),
        // To report this would fail in the same way.
        () => ({}),
      ),
  );

/** Only errors, and what the user writes in "Report issue". */
export function startSentry(dsn: string): void {
  if (Sentry.isInitialized()) {
    return;
  }
  const { PROD, VITE_SENTRY_RELEASE: release } = import.meta.env;
  Sentry.init({
    dsn,
    ...(release ? { release } : {}),
    environment: PROD ? "production" : "development",
    transport: withCleanAddresses(sendToServer, location.origin),
    integrations: (defaults) => [
      // Counts visits.
      ...defaults.filter(({ name }) => name !== "BrowserSession"),
      // The names of what the user clicks on, and the console, can hold their data.
      Sentry.breadcrumbsIntegration({ console: false, dom: false }),
      Sentry.feedbackIntegration({ autoInject: false, enableScreenshot: false }),
    ],
  });
}
