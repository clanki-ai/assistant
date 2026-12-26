import { pathToFileURL } from "node:url";

import {
  createClient,
  type Client,
  type InArgs,
  type InStatement,
  type ResultSet,
  type Row,
} from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

import { ensurePrivateDatabaseFile } from "./private-file.ts";
import * as schema from "./schema.ts";

const BUSY_TIMEOUT_MS = 5_000;

/**
 * libSQL rows are array-like: `length` is a non-enumerable property holding the
 * column count, which hides a user-defined column of that name. Rebuild
 * such rows from their values.
 */
function exposeLengthColumn(result: ResultSet): ResultSet {
  if (!result.columns.includes("length")) {
    return result;
  }

  const rows = result.rows.map((row) => {
    const plain: Row = { length: 0 };
    for (const [position, column] of result.columns.entries()) {
      Object.defineProperty(plain, column, { value: row[position], enumerable: true });
    }
    return plain;
  });
  return { ...result, rows };
}

function withLengthColumns(client: Client): Client {
  const execute = client.execute.bind(client);
  const batch = client.batch.bind(client);

  client.execute = async (statement: InStatement, args?: InArgs) =>
    exposeLengthColumn(
      typeof statement === "string" ? await execute(statement, args) : await execute(statement),
    );
  client.batch = async (statements, mode) =>
    (await batch(statements, mode)).map(exposeLengthColumn);
  return client;
}

export type OpenDatabaseOptions = {
  /** Path of the SQLite file. Created when missing, readable by the owner only. */
  file: string;
  migrationsFolder: string;
};

/** Opens a SQLite file that has all migrations. Other processes may have it open too. */
export async function connectDatabase(file: string) {
  ensurePrivateDatabaseFile(file);

  const client = withLengthColumns(
    createClient({ url: pathToFileURL(file).href, timeout: BUSY_TIMEOUT_MS }),
  );
  try {
    await client.execute("PRAGMA journal_mode = WAL");
    return drizzle(client, { schema });
  } catch (error) {
    client.close();
    throw error;
  }
}

/** In `PRAGMA user_version`, once the database holds nothing of the removed accounts. */
const ERASED_VERSION = 1;

/**
 * Deleted data stays readable in the file, such as the passwords and sessions of the accounts that
 * the migrations removed. So this writes the database anew, once. It needs as much free space as the
 * database takes. The version is set last, so after a crash or a failure the next start tries again.
 */
async function eraseRemovedAccounts(client: Client): Promise<void> {
  const version = (await client.execute("PRAGMA user_version")).rows[0]?.user_version;
  if (Number(version) >= ERASED_VERSION) {
    return;
  }
  try {
    await client.execute("VACUUM");
    // Moves it from the write-ahead log into the database, and empties the log.
    const [result] = (await client.execute("PRAGMA wal_checkpoint(TRUNCATE)")).rows;
    if (result.busy !== 0) {
      throw new Error("Another program has the database open.");
    }
    await client.execute(`PRAGMA user_version = ${ERASED_VERSION}`);
  } catch (error) {
    console.warn(
      "Could not erase what is left of the removed accounts from the database. The next start tries again.",
      error,
    );
  }
}

/** Opens the SQLite file and applies pending migrations. libSQL enforces foreign keys by default. */
export async function openDatabase({ file, migrationsFolder }: OpenDatabaseOptions) {
  const db = await connectDatabase(file);
  try {
    await migrate(db, { migrationsFolder });
    await eraseRemovedAccounts(db.$client);
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;
