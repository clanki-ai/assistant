import { findCredentialSecret, getConfig, getCredentialSecret } from "#/config/index.ts";
import { createCredentialStore } from "@clanki/db/credentials";

/** Reads the configuration when it is needed, because services also start without credentials. */
export const credentialSecret = {
  find: () => findCredentialSecret(getConfig()),
  findOrCreate: () => getCredentialSecret(getConfig()),
};

export const credentials = createCredentialStore(credentialSecret);
