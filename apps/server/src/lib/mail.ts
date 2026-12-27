import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { credentials, credentialSecret } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { startMailboxes } from "@clanki/integrations/mail/mail-sync";
import { MailSettings } from "@clanki/integrations/mail/settings";

export const mailSettings = Layer.succeed(MailSettings, {
  provider: gmail,
  credentials,
  onError: captureUnexpectedError,
});

/** Looks for the key first, which refuses one that others could have read. */
export const startMail = Effect.andThen(
  Effect.sync(() => credentialSecret.find()),
  startMailboxes,
);
