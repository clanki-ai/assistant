export const SENTRY_DSN =
  "https://f42fb6113093686eba587b3e55bb54fb@o4511603277168640.ingest.de.sentry.io/4511603281035345";

export const SENTRY_TRACES_SAMPLE_RATE = 0.05;

export function getSentryClientOptions() {
  return {
    dsn: SENTRY_DSN,
    tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
    enableLogs: true,
  };
}

export function getSentryServerOptions() {
  return {
    dsn: SENTRY_DSN,
    tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
    enableLogs: true,
  };
}
