import { getConfig } from "#/config/index.ts";
import type { IntegrationSettings } from "#/lib/integrations/settings.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export function getIntegrationSettings(): IntegrationSettings {
  const { google, gmailPush } = getConfig();
  return { google, gmailPush, onError: captureUnexpectedError };
}
