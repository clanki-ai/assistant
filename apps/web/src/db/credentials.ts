import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { emptyWriteAheadLog, OVERWRITE_DELETED } from "./client.ts";
import { getDb } from "./index.ts";
import { storedCredentials } from "./schema.ts";

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export class UnreadableCredentialError extends Error {
  override name = "UnreadableCredentialError";
}

export type CredentialSecret = {
  /** Null when it does not exist. Reading never makes a new one, which would hide that it is lost. */
  find: () => string | null;
  findOrCreate: () => string;
};

export type CredentialStore = ReturnType<typeof createCredentialStore>;

/**
 * Keeps what gives access to other services, encrypted with a key that is not in the database. A
 * copy of the database alone is then useless. The store never shows the key, and a credential only
 * through `read`.
 */
export function createCredentialStore(secret: CredentialSecret) {
  return {
    /** Returns the statement that stores it, to run in a batch with what refers to its `id`. */
    create(kind: string, value: string) {
      const id = randomUUID();
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv(ALGORITHM, deriveKey(secret.findOrCreate()), nonce);
      cipher.setAAD(getContext(id, kind));
      const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      const sealed = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
      return { id, insert: getDb().insert(storedCredentials).values({ id, kind, sealed }) };
    },

    async read(id: string): Promise<string> {
      const rows = await getDb()
        .select()
        .from(storedCredentials)
        .where(eq(storedCredentials.id, id));
      const row = rows.at(0);
      if (!row) {
        throw new UnreadableCredentialError("The credential does not exist");
      }

      const text = secret.find();
      if (text === null) {
        throw new UnreadableCredentialError(
          'The file "credential-key" is missing from the data folder. Restore it, or enter the credential again',
        );
      }
      const { kind, sealed } = row;
      try {
        const decipher = createDecipheriv(
          ALGORITHM,
          deriveKey(text),
          sealed.subarray(0, NONCE_BYTES),
          {
            authTagLength: TAG_BYTES,
          },
        );
        decipher.setAAD(getContext(id, kind));
        decipher.setAuthTag(sealed.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
        const encrypted = sealed.subarray(NONCE_BYTES + TAG_BYTES);
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
      } catch {
        throw new UnreadableCredentialError("The credential was encrypted with another key");
      }
    },

    /** Returns the statements that delete it, to run in a batch. Call `eraseRemoved` after that. */
    remove(id: string) {
      const db = getDb();
      return [
        // Again, because the database library may have replaced the connection that had it.
        db.run(sql.raw(OVERWRITE_DELETED)),
        db.delete(storedCredentials).where(eq(storedCredentials.id, id)),
      ];
    },

    /** Deletes what was removed from the files of the database too. The next start does it as well. */
    eraseRemoved: () => emptyWriteAheadLog(getDb().$client),
  };
}

/** Not kept in memory: once its file is gone, nothing must be encrypted with it any more. */
function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "", "clanki credentials v1", 32));
}

/** Bound to the encrypted value, so that it cannot be moved to another row. */
function getContext(id: string, kind: string): Buffer {
  return Buffer.from(JSON.stringify([id, kind]));
}
