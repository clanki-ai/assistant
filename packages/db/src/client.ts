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
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import type { SQLiteRaw } from "drizzle-orm/sqlite-core/query-builders/raw";
import * as Schema from "effect/Schema";

import { log } from "@clanki/contracts/log";

import { ensurePrivateDatabaseFile } from "./private-file.ts";
import * as schema from "./schema.ts";

const BUSY_TIMEOUT_MS = 5_000;
/** Short, because the server does nothing else while it waits. */
const CHECKPOINT_TIMEOUT_MS = 50;

/** Without it, deleted data stays readable in the file until its space is reused. */
export const OVERWRITE_DELETED = "PRAGMA secure_delete = ON";

/** `length` of a libSQL row is the column count, which hides a column that the user named so. */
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

const SETTINGS = [OVERWRITE_DELETED, "PRAGMA journal_mode = WAL"];

/**
 * After a busy error, libSQL reports the next writes as done without saving them. So this goes on
 * with a new connection before anything else runs.
 */
function replaceBusyConnections(client: Client): Client {
  const execute = client.execute.bind(client);
  const batch = client.batch.bind(client);
  // oxlint-disable-next-line typescript/no-deprecated -- only one way to call it is, and this turns off all
  const transaction = client.transaction.bind(client);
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
  // Once it has the lock for writing, nothing later in it can be busy.
  // oxlint-disable-next-line typescript/no-deprecated -- only one way to call it is, and this turns off all
  client.transaction = () => run(() => transaction("write"));
  return client;
}

export type OpenDatabaseOptions = {
  file: string;
  migrationsFolder: string;
};

function createPrivateClient(file: string): Client {
  ensurePrivateDatabaseFile(file);
  return replaceBusyConnections(
    // One connection, because SETTINGS belong to it. Every statement blocks, so more are not faster.
    createClient({ url: pathToFileURL(file).href, timeout: BUSY_TIMEOUT_MS, concurrency: 1 }),
  );
}

export async function connectDatabase(file: string) {
  const client = withLengthColumns(createPrivateClient(file));
  // While one is open, every other statement fails, because there is only one connection.
  // oxlint-disable-next-line typescript/no-deprecated -- only one way to call it is, and this turns off all
  client.transaction = () => Promise.reject(new Error("Transactions are off: use `db.batch()`"));
  try {
    // Applies SETTINGS, so that a database that cannot be used fails here.
    await client.execute("SELECT 1");
    return drizzle(client, { schema });
  } catch (error) {
    client.close();
    throw error;
  }
}

export async function getDatabaseFile(client: Client): Promise<string> {
  const [database] = (await client.execute("PRAGMA database_list")).rows;
  return Schema.decodeUnknownSync(Schema.String)(database?.file);
}

/** Until this runs, the log still has what was deleted. False when another program has it open. */
export async function emptyWriteAheadLog(client: Client): Promise<boolean> {
  const url = pathToFileURL(await getDatabaseFile(client)).href;
  // The timeout belongs to a connection, so this takes one of its own.
  const other = createClient({ url, timeout: CHECKPOINT_TIMEOUT_MS, concurrency: 1 });
  try {
    const [result] = (await other.execute("PRAGMA wal_checkpoint(TRUNCATE)")).rows;
    return result?.busy === 0;
  } finally {
    other.close();
  }
}

/** For what the last server deleted, when it ended before it could erase that. */
async function eraseDeleted(client: Client): Promise<void> {
  const problem = await emptyWriteAheadLog(client).then(
    (isEmpty) => (isEmpty ? null : "Another program has the database open."),
    (error: unknown) => error,
  );
  if (problem !== null) {
    log.warn(
      "Could not erase deleted data from the write-ahead log of the database. The next start tries again.",
      problem,
    );
  }
}

/** libSQL enforces foreign keys by default. */
export async function openDatabase({ file, migrationsFolder }: OpenDatabaseOptions) {
  const db = await connectDatabase(file);
  try {
    await migrate(db, { migrationsFolder });
    await eraseDeleted(db.$client);
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

/**
 * For a library with tables of its own, protected like the main database. It may use transactions, and
 * must itself keep other statements out while one is open.
 */
export async function openLibraryDatabase(file: string): Promise<Client> {
  const client = createPrivateClient(file);
  try {
    await client.execute("SELECT 1");
    await eraseDeleted(client);
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
}

type DrizzleDatabase = Awaited<ReturnType<typeof openDatabase>>;

/** Drizzle lets callers name any type for the rows of raw SQL. Unknown forces `trustRows()`. */
type RawQueries = {
  all: (query: SQL) => SQLiteRaw<unknown[]>;
  get: (query: SQL) => SQLiteRaw<unknown>;
  values: (query: SQL) => SQLiteRaw<unknown[][]>;
};

export type Database = Omit<DrizzleDatabase, keyof RawQueries> & RawQueries;
