import * as Sentry from "@sentry/node";

/** Without a DSN nothing is initialised, and capturing errors only logs them. */
export function initServerSentry({ dsn, release }: { dsn?: string; release?: string }): void {
  if (!dsn || Sentry.isInitialized()) {
    return;
  }

  Sentry.init({
    dsn,
    release,
    environment: import.meta.env.PROD ? "production" : "development",
  });
}

export async function flushServerSentry(): Promise<void> {
  if (Sentry.isInitialized()) {
    await Sentry.flush(2_000);
  }
}
