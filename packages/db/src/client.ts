import { pathToFileURL } from "node:url";

import {
  createClient,
  LibsqlError,
  type Client,
  type InArgs,
  type InStatement,
  type ResultSet,
  type Row,
} from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { z } from "zod";

import { log } from "@clanki/contracts/log";

import { ensurePrivateDatabaseFile } from "./private-file.ts";
import * as schema from "./schema.ts";

const BUSY_TIMEOUT_MS = 5_000;
/** The server does nothing else while it waits, and this can be done later. */
const CHECKPOINT_TIMEOUT_MS = 50;

/** Overwrites what is deleted. Otherwise it stays readable in the file until its space is reused. */
export const OVERWRITE_DELETED = "PRAGMA secure_delete = ON";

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
    (await batch(statements, mode)).map((result) => exposeLengthColumn(result));
  return client;
}

/** Belong to a connection, except the last one, which the file keeps. */
const SETTINGS = [OVERWRITE_DELETED, "PRAGMA journal_mode = WAL"];

/**
 * After a statement that failed because the database was busy, libSQL reports the next writes as
 * done without saving them. It never resets that statement, and SQLite commits nothing while one is
 * in progress. So this continues on a new connection, before anything else runs. The old one keeps
 * its file handles until garbage collection, which is about two per busy error.
 */
function replaceBusyConnections(client: Client): Client {
  const execute = client.execute.bind(client);
  const batch = client.batch.bind(client);
  let isNew = true;
  let last: Promise<unknown> = Promise.resolve();

  function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = last.then(async () => {
      try {
        for (const setting of isNew ? SETTINGS : []) {
          await execute(setting);
        }
        isNew = false;
        return await operation();
      } catch (error) {
        if (error instanceof LibsqlError && error.code === "SQLITE_BUSY" && !client.closed) {
          isNew = true;
          client.reconnect();
        }
        throw error;
      }
    });
    last = result.catch(() => undefined);
    return result;
  }

  client.execute = (statement: InStatement, args?: InArgs) =>
    run(() => (typeof statement === "string" ? execute(statement, args) : execute(statement)));
  client.batch = (statements, mode) => run(() => batch(statements, mode));
  // It would keep the connection for longer than one call, where this cannot replace it.
  // oxlint-disable-next-line typescript/no-deprecated -- only one way to call it is, and this turns off all
  client.transaction = () => Promise.reject(new Error("Transactions are off: use `db.batch()`"));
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

  const created = replaceBusyConnections(
    // One connection, because the settings below belong to it. Every statement blocks, so more would
    // not be faster.
    createClient({ url: pathToFileURL(file).href, timeout: BUSY_TIMEOUT_MS, concurrency: 1 }),
  );
  const client = withLengthColumns(created);
  try {
    // Makes the settings, so that a database that cannot be used fails here.
    await client.execute("SELECT 1");
    return drizzle(client, { schema });
  } catch (error) {
    client.close();
    throw error;
  }
}

/**
 * Moves everything from the write-ahead log into the database, and empties the log. Until then the
 * log still has what was deleted.
 */
export async function emptyWriteAheadLog(client: Client): Promise<void> {
  const [database] = (await client.execute("PRAGMA database_list")).rows;
  const url = pathToFileURL(z.string().parse(database?.file)).href;
  // The timeout belongs to a connection, so this takes one of its own.
  const other = createClient({ url, timeout: CHECKPOINT_TIMEOUT_MS, concurrency: 1 });
  try {
    const [result] = (await other.execute("PRAGMA wal_checkpoint(TRUNCATE)")).rows;
    if (result?.busy !== 0) {
      throw new Error("Another program has the database open.");
    }
  } finally {
    other.close();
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
  const isErased = Number(version) >= ERASED_VERSION;
  try {
    if (!isErased) {
      await client.execute("VACUUM");
    }
    // Also when the last server ended before it could do this.
    await emptyWriteAheadLog(client);
    if (!isErased) {
      await client.execute(`PRAGMA user_version = ${ERASED_VERSION}`);
    }
  } catch (error) {
    log.warn(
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
