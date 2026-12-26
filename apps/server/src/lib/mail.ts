import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { findCredentialSecret, getConfig, getCredentialSecret } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { createCredentialStore } from "@clanki/db/credentials";
import { startMailboxes } from "@clanki/integrations/mail/mail-sync";
import { MailSettings } from "@clanki/integrations/mail/settings";

/** Reads the configuration when it is needed, because services also start without mail. */
const secret = {
  find: () => findCredentialSecret(getConfig()),
  findOrCreate: () => getCredentialSecret(getConfig()),
};

export const mailSettings = Layer.succeed(MailSettings, {
  provider: gmail,
  credentials: createCredentialStore(secret),
  onError: captureUnexpectedError,
});

/** Connects to the mailboxes. Refuses when others could have read the key, or when it is damaged. */
export const startMail = Effect.andThen(
  Effect.sync(() => secret.find()),
  startMailboxes,
);
