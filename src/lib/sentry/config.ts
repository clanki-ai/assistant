const DEFAULT_TRACES_SAMPLE_RATE = 0.05;

function readOptionalEnv(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readSampleRate(value: string | undefined) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    return DEFAULT_TRACES_SAMPLE_RATE;
  }

  return parsed;
}

export function getSentryDsnFromImportMetaEnv() {
  return readOptionalEnv(import.meta.env.VITE_SENTRY_DSN);
}

export function isSentryConfigured(dsn = getSentryDsnFromImportMetaEnv()) {
  return Boolean(dsn);
}

export function getSentryClientOptions() {
  const dsn = getSentryDsnFromImportMetaEnv();
  if (!dsn) {
    return null;
  }

  return {
    dsn,
    tracesSampleRate: readSampleRate(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE),
    enableLogs: true,
  };
}

export function getSentryServerOptions(env: Env) {
  const dsn = readOptionalEnv(env.SENTRY_DSN) ?? readOptionalEnv(env.VITE_SENTRY_DSN);
  if (!dsn) {
    return null;
  }

  return {
    dsn,
    tracesSampleRate: readSampleRate(
      env.SENTRY_TRACES_SAMPLE_RATE ?? env.VITE_SENTRY_TRACES_SAMPLE_RATE,
    ),
    enableLogs: true,
  };
}
