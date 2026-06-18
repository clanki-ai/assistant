export const POSTHOG_EU_HOST = "https://eu.i.posthog.com";

function readOptionalEnv(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getPostHogHost() {
  return readOptionalEnv(import.meta.env.VITE_POSTHOG_HOST) ?? POSTHOG_EU_HOST;
}

export function getPostHogProjectToken() {
  return readOptionalEnv(import.meta.env.VITE_POSTHOG_PROJECT_TOKEN);
}

export function isPostHogConfigured() {
  return Boolean(getPostHogProjectToken());
}

export function getPostHogClientOptions() {
  return {
    api_host: getPostHogHost(),
    defaults: "2026-01-30" as const,
    capture_exceptions: true,
    capture_pageview: "history_change" as const,
  };
}
