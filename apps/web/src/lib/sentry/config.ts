function blankToUndefined(value: string | undefined): string | undefined {
  return value?.trim() === "" ? undefined : value?.trim();
}

/** Set at build time. Without it the browser SDK is not loaded and nothing is sent. */
export const SENTRY_CLIENT_DSN = blankToUndefined(import.meta.env.VITE_SENTRY_DSN);

const SENTRY_RELEASE = blankToUndefined(import.meta.env.VITE_SENTRY_RELEASE);

export function getSentryClientOptions() {
  return {
    dsn: SENTRY_CLIENT_DSN,
    tracesSampleRate: 0.05,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1,
    enableLogs: true,
    environment: import.meta.env.PROD ? "production" : "development",
    ...(SENTRY_RELEASE ? { release: SENTRY_RELEASE } : {}),
  };
}
