import { and, eq, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import { formatMoment } from "@clanki/contracts/dates";
import { AppError } from "@clanki/contracts/errors";
import type {
  ColumnShape,
  ColumnType,
  ExternalKey,
  ListRowsOptions,
  OntologyEvent,
  RowValues,
} from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { type Database, query } from "@clanki/db/service";
import { announce } from "@clanki/db/changes";
import { queryEntities } from "@clanki/db/entity-queries";
import { entityNameInSql, quoteIdentifier, trustRows } from "@clanki/db/raw-sql";
import { integrationExternalIds } from "@clanki/db/schema";

import { getEntityByName, requireEntityByName } from "./entities.ts";
import { publishRowEvents } from "./events.ts";
import { getEntityColumns } from "./introspect.ts";
import { listLinks } from "./links.ts";
import { validateListRowsOptions } from "./row-query.ts";
import {
  InvalidRowInput,
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  type RowRecord,
  type SavedRow,
} from "./row-validation.ts";
import { RowSource } from "./write-context.ts";

class RowNotFound extends AppError {
  readonly _tag = "RowNotFound";

  constructor(rowId: number) {
    super(`Row with id ${rowId} not found`, "row_not_found", 404);
  }
}

class RowsTooSlow extends AppError {
  readonly _tag = "RowsTooSlow";

  constructor(entityName: string) {
    super(
      `Reading the rows of "${entityName}" took too long, so it was stopped`,
      "query_failed",
      400,
    );
  }
}

class RowReferenced extends AppError {
  readonly _tag = "RowReferenced";

  constructor(rowId: number, by: string) {
    super(`Row with id ${rowId} is referenced by ${by}`, "row_referenced", 409);
  }
}

class RowsManaged extends AppError {
  readonly _tag = "RowsManaged";

  constructor(entityName: string, managedBy: string) {
    super(
      `Only the integration "${managedBy}" can add and delete rows of "${entityName}"`,
      "integration_managed",
      403,
    );
  }
}

class ColumnManaged extends AppError {
  readonly _tag = "ColumnManaged";

  constructor(entityName: string, columnName: string) {
    super(
      `Only the integration can change column "${columnName}" of "${entityName}"`,
      "integration_managed",
      403,
    );
  }
}

/** More than what SQL may read, because one row can hold a mail of several megabytes. */
const MAX_CHARACTERS = 20_000_000;

/** Adding and deleting rows. An integration says which row of its own it means, with a key. */
export const checkRowsUnmanaged = Effect.fnUntraced(function* (entityName: string) {
  const managedBy = (yield* getEntityByName(entityName))?.managedBy;
  if (managedBy) {
    return yield* Effect.fail(new RowsManaged(entityName, managedBy));
  }
});

/** Others can fill the columns that they added to the table of an integration. */
export const checkColumnsUnmanaged = Effect.fnUntraced(function* (
  entityName: string,
  names: readonly string[],
) {
  const columns = yield* getEntityColumns(entityName);
  const managed = columns.find(({ name, isManaged }) => isManaged && names.includes(name));
  if (managed) {
    return yield* Effect.fail(new ColumnManaged(entityName, managed.name));
  }
});

const loadRowMutationContext = Effect.fnUntraced(function* (entityName: string) {
  const { tableName } = yield* requireEntityByName(entityName);
  const columns = yield* getEntityColumns(entityName);
  const foreignKeys = (yield* listLinks).filter(({ source }) => source === entityName);
  return { tableName, columns, foreignKeys };
});

type Links = Effect.Success<typeof listLinks>;

const validateRowsForInsert = (
  columns: ColumnShape[],
  foreignKeys: Links,
  rows: readonly RowValues[],
) =>
  Effect.forEach(rows, (values, index) =>
    validateAndNormalizeRowValues(columns, values).pipe(
      Effect.tap((row) => assertForeignKeyTargetsExist(row, foreignKeys)),
      Effect.mapError(
        (error) =>
          new InvalidRowInput(`Row ${index + 1}: ${error.message}`, error.code, error.status, {
            cause: error,
          }),
      ),
    ),
  );

const assertForeignKeyTargetsExist = Effect.fnUntraced(function* (
  values: RowRecord,
  foreignKeys: Links,
) {
  for (const { columnName, target } of foreignKeys) {
    // An update leaves out the columns that stay the same.
    const value = values[columnName];
    if (value === undefined || value === null) {
      continue;
    }

    if (!(yield* findRow(target, { id: value }))) {
      return yield* Effect.fail(
        new InvalidRowInput(
          `Referenced ${target} id ${value} does not exist for column "${columnName}"`,
          "foreign_key_not_found",
          404,
        ),
      );
    }
  }
});

/** Only for a write, which has to know the current state. All else reads with `listRows()`. */
const findRow = Effect.fnUntraced(function* (entityName: string, values: RowRecord) {
  const { tableName } = yield* requireEntityByName(entityName);
  const matches = Object.entries(values).map(
    ([name, value]) => sql`${sql.raw(quoteIdentifier(name))} IS ${value}`,
  );
  const rows = yield* query((db) =>
    db.all(
      sql`SELECT * FROM ${sql.identifier(tableName)} WHERE ${sql.join(matches, sql` AND `)} ORDER BY id LIMIT 1`,
    ),
  );
  return trustRows<SavedRow>(rows).at(0);
});

/** Like SQLite itself, it never reuses the id of a deleted row. */
const getNextRowId = (tableName: string) =>
  Effect.map(
    query((db) => db.all(sql`SELECT seq FROM sqlite_sequence WHERE name = ${tableName}`)),
    (sequences) => (trustRows<{ seq: number }>(sequences).at(0)?.seq ?? 0) + 1,
  );

/**
 * A write reads the current state to know what the row will look like, so nothing may change in
 * between. All writes of the process must share this one.
 */
export const oneAtATime = Semaphore.withPermit(Semaphore.makeUnsafe(1));

export function readStoredValue(type: ColumnType | undefined, value: string | number) {
  switch (type) {
    case "boolean":
      return Boolean(value);
    case "datetime":
      return formatMoment(Number(value));
    default:
      return value;
  }
}

/**
 * An automation has to see what the column says it is: a boolean instead of 1 or 0, and a moment as
 * ISO text in the time zone of the user instead of milliseconds. It can write all of it back.
 */
export const readStoredRows = Effect.fnUntraced(function* (
  entityName: string,
  rows: readonly SavedRow[],
) {
  const columns = yield* getEntityColumns(entityName);
  const types = new Map(columns.map(({ name, type }) => [name, type]));
  return rows.map((row): RowValues =>
    Object.fromEntries(
      Object.entries(row).map(([name, value]) => [
        name,
        value === null ? null : readStoredValue(types.get(name), value),
      ]),
    ),
  );
});

type RowChange = Pick<OntologyEvent, "type"> & {
  row: SavedRow;
  external: ExternalKey | undefined;
};

const writeWithEvents = Effect.fnUntraced(function* (
  entity: string,
  write: SQL,
  changes: RowChange[],
  getStatements: (db: Database) => Array<BatchItem<"sqlite">> = () => [],
) {
  const source = yield* RowSource;
  const rowsOfEvents = yield* readStoredRows(
    entity,
    changes.map(({ row }) => row),
  );
  const additions = yield* publishRowEvents(
    Arr.zipWith(changes, rowsOfEvents, ({ type, row: { id }, external }, row) => ({
      id: crypto.randomUUID(),
      type,
      entity,
      rowId: id,
      row,
      ...(external ? { external } : {}),
      source,
      occurredAt: new Date().toISOString(),
    })),
  );
  const rows = yield* query(async (db) => {
    const [written] = await db.batch([
      db.all(write),
      ...getStatements(db),
      ...additions.getStatements(db),
    ]);
    // In here, because an interruption waits for a query and no longer.
    announce([topics.rows(entity), ...additions.topics]);
    return written;
  });
  return trustRows<SavedRow>(rows);
});

const assertNoInboundReferences = Effect.fnUntraced(function* (entityName: string, rowId: number) {
  for (const { source, target, columnName } of yield* listLinks) {
    if (target !== entityName) {
      continue;
    }
    if (yield* findRow(source, { [columnName]: rowId })) {
      return yield* Effect.fail(new RowReferenced(rowId, `${source}.${columnName}`));
    }
  }
});

/** Reads apart from the server, so that a slow read holds up nothing else. */
export const listRows = Effect.fnUntraced(function* (
  entityName: string,
  options: ListRowsOptions = {},
) {
  const { tableName } = yield* requireEntityByName(entityName);
  const { filters, beforeId, columns, sortColumn, order, limit } = yield* validateListRowsOptions(
    yield* getEntityColumns(entityName),
    options,
  );

  const conditions = Object.keys(filters).map((name) => `${quoteIdentifier(name)} IS ?`);
  const params = Object.values(filters);
  if (beforeId !== undefined) {
    conditions.push("id < ?");
    params.push(beforeId);
  }
  // By id too, so that rows with the same value always come in the same order.
  const sorted = [sortColumn, "id"].map((name) => `${quoteIdentifier(name)} ${order}`).join(", ");
  const { rows } = yield* queryEntities({
    sql: [
      `SELECT ${columns?.map((name) => quoteIdentifier(name)).join(", ") ?? "*"}`,
      `FROM ${quoteIdentifier(entityNameInSql(entityName))}`,
      ...(conditions.length > 0 ? [`WHERE ${conditions.join(" AND ")}`] : []),
      `ORDER BY ${sorted} LIMIT ?`,
    ].join(" "),
    params: [...params, limit],
    entities: [{ name: entityName, tableName }],
    maxCharacters: MAX_CHARACTERS,
  }).pipe(Effect.catchTag("QueryTooSlow", () => Effect.fail(new RowsTooSlow(entityName))));
  return trustRows<SavedRow>([...rows]);
});

const findExternalRowId = (externalKey: ExternalKey) =>
  Effect.map(
    query((db) =>
      db
        .select()
        .from(integrationExternalIds)
        .where(
          and(
            eq(integrationExternalIds.integrationId, externalKey.integrationId),
            eq(integrationExternalIds.externalKind, externalKey.externalKind),
            eq(integrationExternalIds.externalId, externalKey.externalId),
          ),
        )
        .limit(1),
    ),
    (records) => records.at(0)?.rowId,
  );

const writeNewRows = Effect.fnUntraced(function* (
  entityName: string,
  rows: readonly RowValues[],
  externalKey?: ExternalKey,
) {
  if (!externalKey) {
    yield* checkRowsUnmanaged(entityName);
  }
  const { tableName, columns, foreignKeys } = yield* loadRowMutationContext(entityName);
  const normalized = yield* validateRowsForInsert(columns, foreignKeys, rows);

  // Ids are chosen here instead of by SQLite, so that events can carry the complete row.
  const nextId = yield* getNextRowId(tableName);
  const columnNames = columns.map((column) => column.name);
  const newRows = normalized.map((values, index): SavedRow => ({ ...values, id: nextId + index }));
  const valueGroups = newRows.map(
    (row) =>
      sql`(${sql.join(
        columnNames.map((name) => sql`${row[name]}`),
        sql`, `,
      )})`,
  );

  return yield* writeWithEvents(
    entityName,
    sql`INSERT INTO ${sql.identifier(tableName)} (${sql.raw(columnNames.map((name) => quoteIdentifier(name)).join(", "))}) VALUES ${sql.join(valueGroups, sql`, `)} RETURNING *`,
    newRows.map((row) => ({
      type: "row.created",
      row,
      external: externalKey,
    })),
    (db) =>
      externalKey
        ? newRows.map(({ id }) =>
            db.insert(integrationExternalIds).values({ ...externalKey, entityName, rowId: id }),
          )
        : [],
  );
});

const writeRowChanges = Effect.fnUntraced(function* (
  entityName: string,
  rowId: number,
  values: RowValues,
  externalKey?: ExternalKey,
) {
  if (!externalKey) {
    yield* checkColumnsUnmanaged(entityName, Object.keys(values));
  }
  const { tableName, columns, foreignKeys } = yield* loadRowMutationContext(entityName);
  const changes = yield* validatePartialRowValues(columns, values);
  yield* assertForeignKeyTargetsExist(changes, foreignKeys);

  const current =
    (yield* findRow(entityName, { id: rowId })) ?? (yield* Effect.fail(new RowNotFound(rowId)));

  const setClauses = Object.entries(changes).map(
    ([column, value]) => sql`${sql.raw(quoteIdentifier(column))} = ${value}`,
  );
  const [row] = yield* writeWithEvents(
    entityName,
    sql`UPDATE ${sql.identifier(tableName)} SET ${sql.join(setClauses, sql`, `)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} RETURNING *`,
    [
      {
        type: "row.updated",
        row: { ...current, ...changes, id: rowId },
        external: externalKey,
      },
    ],
  );
  return row ?? (yield* Effect.die(new Error("The row was not returned after it was updated")));
});

const writeRowDeletion = Effect.fnUntraced(function* (
  entityName: string,
  row: SavedRow,
  external?: ExternalKey,
) {
  const { tableName } = yield* requireEntityByName(entityName);
  yield* writeWithEvents(
    entityName,
    sql`DELETE FROM ${sql.identifier(tableName)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${row.id} RETURNING *`,
    [{ type: "row.deleted", row, external }],
    (db) => [
      db
        .delete(integrationExternalIds)
        .where(
          and(
            eq(integrationExternalIds.entityName, entityName),
            eq(integrationExternalIds.rowId, row.id),
          ),
        ),
    ],
  );
});

export const insertRows = (entityName: string, rows: readonly RowValues[]) =>
  oneAtATime(writeNewRows(entityName, rows));

export const updateRow = (entityName: string, rowId: number, values: RowValues) =>
  oneAtATime(writeRowChanges(entityName, rowId, values));

export const upsertMatchingRow = Effect.fnUntraced(function* (
  entityName: string,
  matchOn: RowValues,
  values: RowValues,
) {
  yield* requireEntityByName(entityName);
  const matches = yield* validatePartialRowValues(yield* getEntityColumns(entityName), matchOn);
  const existing = yield* findRow(entityName, matches);
  if (existing) {
    const row = yield* writeRowChanges(entityName, existing.id, values);
    return { row, created: false };
  }
  const [row] = yield* writeNewRows(entityName, [values]);
  return { row, created: true };
}, oneAtATime);

export const upsertRow = Effect.fnUntraced(function* (
  entityName: string,
  values: RowValues,
  externalKey: ExternalKey,
) {
  const existingRowId = yield* findExternalRowId(externalKey);
  if (existingRowId !== undefined) {
    const row = yield* writeRowChanges(entityName, existingRowId, values, externalKey);
    return { row, created: false };
  }

  const [row] = yield* writeNewRows(entityName, [values], externalKey);
  if (!row) {
    return yield* Effect.die(new Error("The row was not returned after it was created"));
  }
  return { row, created: true };
}, oneAtATime);

export const deleteRow = Effect.fnUntraced(function* (entityName: string, rowId: number) {
  yield* requireEntityByName(entityName);
  yield* checkRowsUnmanaged(entityName);
  const row =
    (yield* findRow(entityName, { id: rowId })) ?? (yield* Effect.fail(new RowNotFound(rowId)));
  yield* assertNoInboundReferences(entityName, rowId);
  yield* writeRowDeletion(entityName, row);
  return row;
}, oneAtATime);

export const deleteRowByExternalKey = Effect.fnUntraced(function* (
  entityName: string,
  externalKey: ExternalKey,
) {
  const rowId = yield* findExternalRowId(externalKey);
  const row = rowId === undefined ? undefined : yield* findRow(entityName, { id: rowId });
  if (!row) {
    return false;
  }
  yield* assertNoInboundReferences(entityName, row.id);
  yield* writeRowDeletion(entityName, row, externalKey);
  return true;
}, oneAtATime);
