import { findCredentialSecret, getConfig, getCredentialSecret } from "#/config/index.ts";
import { createCredentialStore } from "@clanki/db/credentials";
import type { MailSettings } from "#/lib/integrations/mail/live-mailbox.ts";
import { createMailSync, type MailSync } from "#/lib/integrations/mail/mail-sync.ts";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

/** On `globalThis`, so that a dev-server reload can end the connections of the previous version. */
const holder = globalThis as typeof globalThis & { clankiMailSync?: MailSync };

/** Connects to the mailboxes. Tests pass the settings for a server of their own. */
export async function startMail(settings: Partial<MailSettings> = {}): Promise<void> {
  await stopMail();
  const config = getConfig();
  const secret = {
    find: () => findCredentialSecret(config),
    findOrCreate: () => getCredentialSecret(config),
  };
  // Refuses to start when others could have read the key, or when it is damaged.
  secret.find();
  const mail = createMailSync({
    provider: gmail,
    credentials: createCredentialStore(secret),
    onError: captureUnexpectedError,
    ...settings,
  });
  holder.clankiMailSync = mail;
  await mail.start();
}

export async function stopMail(): Promise<void> {
  const mail = holder.clankiMailSync;
  holder.clankiMailSync = undefined;
  await mail?.stop();
}

export function getMail(): MailSync {
  if (!holder.clankiMailSync) {
    throw new Error("The server has not started");
  }
  return holder.clankiMailSync;
}
