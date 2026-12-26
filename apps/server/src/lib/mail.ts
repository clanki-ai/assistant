import { findCredentialSecret, getConfig, getCredentialSecret } from "#/config/index.ts";
import { createCredentialStore } from "@clanki/db/credentials";
import { createMailSync, type MailSync } from "@clanki/integrations/mail/mail-sync";
import { gmail } from "@clanki/contracts/integrations/mail/provider";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect } from "#/lib/services.ts";

/** On `globalThis`, so that a dev-server reload can end the connections of the previous version. */
const holder = globalThis as typeof globalThis & { clankiMailSync?: MailSync | undefined };

/** Connects to the mailboxes. */
export async function startMail(): Promise<void> {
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
    runEffect,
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
