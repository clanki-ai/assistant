import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { gmail } from "@clanki/contracts/integrations/mail/provider";
import * as integrations from "@clanki/integrations";
import { credentials, credentialSecret } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const integrationSettings = Layer.succeed(integrations.IntegrationSettings, {
  provider: gmail,
  credentials,
  onError: captureUnexpectedError,
});

/** Looks for the key first, which refuses one that others could have read. */
export const startIntegrations = Effect.andThen(
  Effect.sync(() => credentialSecret.find()),
  integrations.startIntegrations,
);
