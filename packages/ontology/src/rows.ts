import { and, eq, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import { AppError } from "@clanki/contracts/errors";
import type {
  EntityColumn,
  ExternalKey,
  ListRowsOptions,
  ListRowsQuery,
  OntologyEvent,
  RowValues,
} from "@clanki/contracts/ontology/types";
import type { Database } from "@clanki/db";
import { entityTableName } from "@clanki/db/entity-tables";
import { quoteIdentifier } from "@clanki/db/identifiers";
import { integrationExternalIds } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { trustRows } from "@clanki/db/trust-rows";

import { entityTableSql } from "./ddl.ts";
import { requireEntityByName } from "./entities.ts";
import { publishRowEvents } from "./events.ts";
import { getEntityColumns } from "./introspect.ts";
import { listLinks, outboundForeignKeys, type OutboundForeignKey } from "./links.ts";
import {
  parseListRowsQueryParams,
  validateListRowsOptions,
  type NormalizedListRowsOptions,
} from "./row-query.ts";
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

/** Another row links to it, so it cannot be deleted. */
class RowReferenced extends AppError {
  readonly _tag = "RowReferenced";

  constructor(rowId: number, by: string) {
    super(`Row with id ${rowId} is referenced by ${by}`, "row_referenced", 409);
  }
}

class EntityManaged extends AppError {
  readonly _tag = "EntityManaged";

  constructor(entityName: string, managedBy: string) {
    super(
      `Entity "${entityName}" is managed by integration "${managedBy}" and its rows cannot be modified directly`,
      "integration_managed",
      403,
    );
  }
}

type RowMutationOptions = {
  allowIntegrationManaged?: boolean;
  /** The item of an integration that the row is made from. */
  externalKey?: ExternalKey;
};

const requireMutableEntity = Effect.fnUntraced(function* (
  entityName: string,
  options: RowMutationOptions,
) {
  const { managedBy } = yield* requireEntityByName(entityName);
  if (!options.allowIntegrationManaged && managedBy) {
    return yield* Effect.fail(new EntityManaged(entityName, managedBy));
  }
});

const loadRowMutationContext = Effect.fnUntraced(function* (
  entityName: string,
  options: RowMutationOptions,
) {
  yield* requireMutableEntity(entityName, options);
  const columns = yield* getEntityColumns(entityName);
  const foreignKeys = outboundForeignKeys(entityName, yield* listLinks());
  return { columns, foreignKeys };
});

const validateRowsForInsert = (
  columns: EntityColumn[],
  foreignKeys: OutboundForeignKey[],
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
  foreignKeys: OutboundForeignKey[],
) {
  for (const { columnName, targetEntity } of foreignKeys) {
    // An update leaves out the columns that stay the same.
    const value = values[columnName];
    if (value === undefined || value === null) {
      continue;
    }

    if (!(yield* findRow(targetEntity, "id", value))) {
      return yield* Effect.fail(
        new InvalidRowInput(
          `Referenced ${targetEntity} id ${value} does not exist for column "${columnName}"`,
          "foreign_key_not_found",
          404,
        ),
      );
    }
  }
});

const findRow = (entityName: string, columnName: string, value: string | number) =>
  Effect.map(
    query((db) =>
      db.all(
        sql`SELECT * FROM ${sql.raw(entityTableSql(entityName))} WHERE ${sql.raw(quoteIdentifier(columnName))} = ${value} LIMIT 1`,
      ),
    ),
    (rows) => trustRows<SavedRow>(rows).at(0),
  );

/** The id the next row gets. Like SQLite itself, it never reuses the id of a deleted row. */
const getNextRowId = (entityName: string) =>
  Effect.map(
    query((db) =>
      db.all(sql`SELECT seq FROM sqlite_sequence WHERE name = ${entityTableName(entityName)}`),
    ),
    (sequences) => (trustRows<{ seq: number }>(sequences).at(0)?.seq ?? 0) + 1,
  );

/**
 * Row writes run one after another. A write reads the current state to know what the row will look
 * like, so nothing may change in between. Only one process uses the database, so waiting here is
 * enough. Not part of a service, because all writes of the process must share it.
 */
const oneAtATime = Semaphore.withPermit(Semaphore.makeUnsafe(1));

type RowChange = Pick<OntologyEvent, "type" | "entity"> & {
  row: SavedRow;
  external: ExternalKey | undefined;
};

/**
 * Runs the statement that writes rows in one batch with everything that belongs to it,
 * including what the subscribers of the events store. Returns the rows as saved.
 */
const writeWithEvents = Effect.fnUntraced(function* (
  write: SQL,
  changes: RowChange[],
  getStatements: (db: Database) => Array<BatchItem<"sqlite">> = () => [],
) {
  const source = yield* RowSource;
  const publish = yield* publishRowEvents(
    changes.map(({ external, ...change }) => ({
      id: crypto.randomUUID(),
      ...change,
      rowId: change.row.id,
      ...(external ? { external } : {}),
      source,
      occurredAt: new Date().toISOString(),
    })),
  );
  const [rows] = yield* query((db) =>
    db.batch([db.all(write), ...getStatements(db), ...publish(db)]),
  );
  return trustRows<SavedRow>(rows);
});

const assertNoInboundReferences = Effect.fnUntraced(function* (entityName: string, rowId: number) {
  for (const { source, target, columnName } of yield* listLinks()) {
    if (target !== entityName || source === null) {
      continue;
    }
    if (yield* findRow(source, columnName, rowId)) {
      return yield* Effect.fail(new RowReferenced(rowId, `${source}.${columnName}`));
    }
  }
});

const listRowRecords = (entityName: string, options: NormalizedListRowsOptions) => {
  const whereClauses = Object.entries(options.filters).map(([columnName, value]) => {
    const columnSql = sql.raw(quoteIdentifier(columnName));
    if (value === null) {
      return sql`${columnSql} IS NULL`;
    }
    return sql`${columnSql} = ${value}`;
  });
  if (options.beforeId !== undefined) {
    whereClauses.push(sql`id < ${options.beforeId}`);
  }

  const selected = options.columns?.map((name) => quoteIdentifier(name)).join(", ") ?? "*";
  let statement = sql`SELECT ${sql.raw(selected)} FROM ${sql.raw(entityTableSql(entityName))}`;
  if (whereClauses.length > 0) {
    statement = sql`${statement} WHERE ${sql.join(whereClauses, sql` AND `)}`;
  }

  statement = sql`${statement} ORDER BY ${sql.raw(quoteIdentifier(options.sortColumn))} ${sql.raw(options.order)} LIMIT ${options.limit}`;
  return Effect.map(
    query((db) => db.all(statement)),
    (rows) => trustRows<SavedRow>(rows),
  );
};

export const listRows = Effect.fnUntraced(function* (
  entityName: string,
  options: ListRowsOptions = {},
) {
  yield* requireEntityByName(entityName);
  const columns = yield* getEntityColumns(entityName);
  return yield* listRowRecords(entityName, yield* validateListRowsOptions(columns, options));
});

export const listRowsFromQuery = Effect.fnUntraced(function* (
  entityName: string,
  searchParams: URLSearchParams,
  options: ListRowsQuery,
) {
  yield* requireEntityByName(entityName);
  const columns = yield* getEntityColumns(entityName);
  return yield* listRowRecords(
    entityName,
    yield* parseListRowsQueryParams(columns, searchParams, options),
  );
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
  options: RowMutationOptions,
) {
  const { columns, foreignKeys } = yield* loadRowMutationContext(entityName, options);
  const normalized = yield* validateRowsForInsert(columns, foreignKeys, rows);

  // Ids are chosen here instead of by SQLite, so that events can carry the complete row.
  const nextId = yield* getNextRowId(entityName);
  const columnNames = columns.map((column) => column.name);
  const newRows = normalized.map((values, index): SavedRow => ({ ...values, id: nextId + index }));
  const valueGroups = newRows.map(
    (row) =>
      sql`(${sql.join(
        columnNames.map((name) => sql`${row[name]}`),
        sql`, `,
      )})`,
  );

  const { externalKey } = options;
  return yield* writeWithEvents(
    sql`INSERT INTO ${sql.raw(entityTableSql(entityName))} (${sql.raw(columnNames.map((name) => quoteIdentifier(name)).join(", "))}) VALUES ${sql.join(valueGroups, sql`, `)} RETURNING *`,
    newRows.map((row) => ({
      type: "row.created",
      entity: entityName,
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
  options: RowMutationOptions,
) {
  const { columns, foreignKeys } = yield* loadRowMutationContext(entityName, options);
  const changes = yield* validatePartialRowValues(columns, values);
  yield* assertForeignKeyTargetsExist(changes, foreignKeys);

  const current =
    (yield* findRow(entityName, "id", rowId)) ?? (yield* Effect.fail(new RowNotFound(rowId)));

  const setClauses = Object.entries(changes).map(
    ([column, value]) => sql`${sql.raw(quoteIdentifier(column))} = ${value}`,
  );
  const [row] = yield* writeWithEvents(
    sql`UPDATE ${sql.raw(entityTableSql(entityName))} SET ${sql.join(setClauses, sql`, `)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} RETURNING *`,
    [
      {
        type: "row.updated",
        entity: entityName,
        row: { ...current, ...changes, id: rowId },
        external: options.externalKey,
      },
    ],
  );
  return row ?? (yield* Effect.die(new Error("The row was not returned after it was updated")));
});

const writeRowDeletion = (entityName: string, row: SavedRow, external?: ExternalKey) =>
  writeWithEvents(
    sql`DELETE FROM ${sql.raw(entityTableSql(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${row.id} RETURNING *`,
    [{ type: "row.deleted", entity: entityName, row, external }],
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

export const insertRows = (entityName: string, rows: readonly RowValues[]) =>
  oneAtATime(writeNewRows(entityName, rows, {}));

export const updateRow = (entityName: string, rowId: number, values: RowValues) =>
  oneAtATime(writeRowChanges(entityName, rowId, values, {}));

/** Changes the first row with these values, or adds one when there is none. */
export const upsertMatchingRow = Effect.fnUntraced(function* (
  entityName: string,
  matchOn: RowValues,
  values: RowValues,
) {
  const [existing] = yield* listRows(entityName, { filters: matchOn, limit: 1 });
  if (existing) {
    const row = yield* writeRowChanges(entityName, existing.id, values, {});
    return { row, created: false };
  }
  const [row] = yield* writeNewRows(entityName, [values], {});
  return { row, created: true };
}, oneAtATime);

/** Writes the row for an item of an integration: a new one, or the one it made before. */
export const upsertRow = Effect.fnUntraced(function* (
  entityName: string,
  values: RowValues,
  externalKey: ExternalKey,
) {
  const options = { allowIntegrationManaged: true, externalKey };
  const existingRowId = yield* findExternalRowId(externalKey);
  if (existingRowId !== undefined) {
    const row = yield* writeRowChanges(entityName, existingRowId, values, options);
    return { row, created: false };
  }

  const [row] = yield* writeNewRows(entityName, [values], options);
  if (!row) {
    return yield* Effect.die(new Error("The row was not returned after it was created"));
  }
  return { row, created: true };
}, oneAtATime);

export const deleteRow = Effect.fnUntraced(function* (entityName: string, rowId: number) {
  yield* requireMutableEntity(entityName, {});
  const row =
    (yield* findRow(entityName, "id", rowId)) ?? (yield* Effect.fail(new RowNotFound(rowId)));
  yield* assertNoInboundReferences(entityName, rowId);
  yield* writeRowDeletion(entityName, row);
  return row;
}, oneAtATime);

/** Returns whether there was a row for it. */
export const deleteRowByExternalKey = Effect.fnUntraced(function* (
  entityName: string,
  externalKey: ExternalKey,
) {
  const rowId = yield* findExternalRowId(externalKey);
  const row = rowId === undefined ? undefined : yield* findRow(entityName, "id", rowId);
  if (!row) {
    return false;
  }
  yield* writeRowDeletion(entityName, row, externalKey);
  return true;
}, oneAtATime);
