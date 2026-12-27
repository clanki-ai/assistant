import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

import { safeStorage } from "electron";

import type { Vault } from "./connection.ts";

/** One file that only this app can read, with a key from the keychain of the system. */
export function createVault(file: string): Vault {
  return {
    exists: () => existsSync(file),
    load: async () => (await safeStorage.decryptStringAsync(readFileSync(file))).result,
    save: async (text) => {
      writeFileSync(file, await safeStorage.encryptStringAsync(text), { mode: 0o600 });
    },
    remove: () => rmSync(file, { force: true }),
  };
}

export const hasKeychain = () => safeStorage.isAsyncEncryptionAvailable();
