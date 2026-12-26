import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { emptyWriteAheadLog, OVERWRITE_DELETED } from "./client.ts";
import type { Database } from "./index.ts";
import { storedCredentials } from "./schema.ts";
import { query } from "./service.ts";

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** Not an `AppError`, because nobody reports those, and that the key is lost has to be reported. */
export class UnreadableCredentialError extends Error {
  readonly _tag = "UnreadableCredentialError";
  override name = "UnreadableCredentialError";
}

/** Deleted credentials are still in the write-ahead log. Not an `AppError`, to be reported too. */
class CredentialsNotErased extends Error {
  readonly _tag = "CredentialsNotErased";

  constructor() {
    super("Another program has the database open.");
  }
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
    /** Its statement stores it. Run that in a batch with what refers to its `id`. */
    create(kind: string, value: string) {
      const id = randomUUID();
      const sealed = seal(secret.findOrCreate(), getContext(id, kind), value);
      return {
        id,
        insert: (db: Database) => db.insert(storedCredentials).values({ id, kind, sealed }),
      };
    },

    read: Effect.fnUntraced(function* (id: string) {
      const rows = yield* query((db) =>
        db.select().from(storedCredentials).where(eq(storedCredentials.id, id)),
      );
      const row = rows.at(0);
      if (!row) {
        return yield* Effect.fail(new UnreadableCredentialError("The credential does not exist"));
      }

      const text = secret.find();
      if (text === null) {
        return yield* Effect.fail(
          new UnreadableCredentialError(
            'The file "credential-key" is missing from the data folder. Restore it, or enter the credential again',
          ),
        );
      }
      return yield* Effect.try({
        try: () => unseal(text, getContext(id, row.kind), row.sealed),
        catch: (cause) =>
          new UnreadableCredentialError("The credential was encrypted with another key", { cause }),
      });
    }),

    /** Returns the statements that delete it, to run in a batch. Use `eraseRemoved` after that. */
    remove: (db: Database, id: string) => [
      // Again, because the database library may have replaced the connection that had it.
      db.run(sql.raw(OVERWRITE_DELETED)),
      db.delete(storedCredentials).where(eq(storedCredentials.id, id)),
    ],

    /** Deletes what was removed from the files of the database too. The next start does it as well. */
    eraseRemoved: Effect.flatMap(
      query((db) => emptyWriteAheadLog(db.$client)),
      (isErased) => (isErased ? Effect.void : Effect.fail(new CredentialsNotErased())),
    ),
  };
}

function seal(secret: string, context: Buffer, value: string): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret), nonce);
  cipher.setAAD(context);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}

/** Throws when it was sealed with another secret or for another context. */
function unseal(secret: string, context: Buffer, sealed: Buffer): string {
  const key = deriveKey(secret);
  const decipher = createDecipheriv(ALGORITHM, key, sealed.subarray(0, NONCE_BYTES), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(context);
  decipher.setAuthTag(sealed.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
  const encrypted = sealed.subarray(NONCE_BYTES + TAG_BYTES);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

/** Not kept in memory: once its file is gone, nothing must be encrypted with it any more. */
function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "", "clanki credentials v1", 32));
}

/** Bound to the encrypted value, so that it cannot be moved to another row. */
function getContext(id: string, kind: string): Buffer {
  return Buffer.from(JSON.stringify([id, kind]));
}
