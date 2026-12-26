import { and, eq, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { getDb } from "@clanki/db";
import { entityTableName } from "@clanki/db/entity-tables";
import { quoteIdentifier } from "@clanki/db/identifiers";
import { integrationExternalIds } from "@clanki/db/schema";

import { entityTableSql } from "./ddl.ts";
import { AppError } from "@clanki/contracts/errors";
import { requireEntityByName } from "./entities.ts";
import { createRowEvent, publishRowEvents } from "./events.ts";
import { getTableColumns } from "./introspect.ts";
import { listLinks, outboundForeignKeys } from "./links.ts";
import {
  parseListRowsQueryParams,
  validateListRowsOptions,
  type NormalizedListRowsOptions,
} from "./row-query.ts";
import {
  shouldCheckForeignKey,
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  type RowRecord,
  type TableColumnInfo,
} from "./row-validation.ts";
import type {
  ExternalKey,
  ListRowsOptions,
  ListRowsQuery,
  OntologyEvent,
  RowValues,
} from "@clanki/contracts/ontology/types";

type RowMutationOptions = {
  allowIntegrationManaged?: boolean;
  /** The item of an integration that the row is made from. */
  externalKey?: ExternalKey;
};

type SavedRow = RowRecord & { id: number };

function assertEntityRowsMutable(
  entity: Awaited<ReturnType<typeof requireEntityByName>>,
  options: RowMutationOptions = {},
) {
  if (!options.allowIntegrationManaged && entity.managedBy) {
    throw new AppError(
      `Entity "${entity.name}" is managed by integration "${entity.managedBy}" and its rows cannot be modified directly`,
      "integration_managed",
      403,
    );
  }
}

export type UpsertRowResult = {
  row: RowRecord;
  created: boolean;
};

type ForeignKeyConstraint = {
  columnName: string;
  targetEntity: string;
};

async function loadRowMutationContext(entityName: string) {
  const entity = await requireEntityByName(entityName);
  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const foreignKeys = outboundForeignKeys(entityName, await listLinks());

  return { entity, columns, foreignKeys };
}

async function validateRowsForInsert(
  columns: TableColumnInfo[],
  foreignKeys: ForeignKeyConstraint[],
  rows: RowValues[],
) {
  const normalized: RowRecord[] = [];

  for (const [index, values] of rows.entries()) {
    try {
      const row = validateAndNormalizeRowValues(columns, values);
      await assertForeignKeyTargetsExist(row, foreignKeys);
      normalized.push(row);
    } catch (error) {
      if (error instanceof AppError) {
        throw new AppError(`Row ${index + 1}: ${error.message}`, error.code, error.status, {
          cause: error,
        });
      }
      throw error;
    }
  }

  return normalized;
}

async function assertForeignKeyTargetsExist(
  values: RowRecord,
  foreignKeys: ForeignKeyConstraint[],
) {
  const db = getDb();

  for (const foreignKey of foreignKeys) {
    if (!shouldCheckForeignKey(values, foreignKey.columnName)) {
      continue;
    }

    const value = values[foreignKey.columnName];

    const targets = await db.all<{ found: number }>(
      sql`SELECT 1 as found FROM ${sql.raw(entityTableSql(foreignKey.targetEntity))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${value} LIMIT 1`,
    );

    if (!targets.at(0)) {
      throw new AppError(
        `Referenced ${foreignKey.targetEntity} id ${value} does not exist for column "${foreignKey.columnName}"`,
        "foreign_key_not_found",
        404,
      );
    }
  }
}

async function getRowRecord(entityName: string, rowId: number): Promise<SavedRow | undefined> {
  const db = getDb();
  const rows = await db.all<RowRecord>(
    sql`SELECT * FROM ${sql.raw(entityTableSql(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} LIMIT 1`,
  );
  const row = rows.at(0);
  return row && { ...row, id: rowId };
}

/** The id the next row gets. Like SQLite itself, it never reuses the id of a deleted row. */
async function getNextRowId(entityName: string): Promise<number> {
  const sequences = await getDb().all<{ seq: number }>(
    sql`SELECT seq FROM sqlite_sequence WHERE name = ${entityTableName(entityName)}`,
  );
  return (sequences.at(0)?.seq ?? 0) + 1;
}

let lastWrite: Promise<unknown> = Promise.resolve();

/**
 * Runs row writes one after another. A write reads the current state to know what the
 * row will look like, so nothing may change in between. Only one process uses the
 * database, so waiting here is enough.
 */
function oneAtATime<T>(write: () => Promise<T>): Promise<T> {
  const result = lastWrite.then(write);
  lastWrite = result.catch(() => {});
  return result;
}

/**
 * Runs the statement that writes rows in one batch with everything that belongs to it,
 * including what the subscribers of the events store. Returns the rows as saved.
 */
async function writeWithEvents(
  write: SQL,
  events: OntologyEvent[],
  statements: Array<BatchItem<"sqlite">> = [],
): Promise<RowRecord[]> {
  const db = getDb();
  const [rows] = await db.batch([
    db.all<RowRecord>(write),
    ...statements,
    ...(await publishRowEvents(events)),
  ]);
  return rows;
}

async function assertNoInboundReferences(entityName: string, rowId: number) {
  const links = await listLinks();
  const inboundLinks = links.filter(
    (link): link is typeof link & { source: string } =>
      link.target === entityName && link.source !== null,
  );

  const db = getDb();
  for (const link of inboundLinks) {
    const references = await db.all<{ found: number }>(
      sql`SELECT 1 as found FROM ${sql.raw(entityTableSql(link.source))} WHERE ${sql.raw(quoteIdentifier(link.columnName))} = ${rowId} LIMIT 1`,
    );

    if (references.at(0)) {
      throw new AppError(
        `Row with id ${rowId} is referenced by ${link.source}.${link.columnName}`,
        "row_referenced",
        409,
      );
    }
  }
}

async function listRowRecords(
  entityName: string,
  options: NormalizedListRowsOptions,
): Promise<RowRecord[]> {
  const db = getDb();
  const whereClauses = Object.entries(options.filters).map(([columnName, value]) => {
    const columnSql = sql.raw(quoteIdentifier(columnName));
    if (value === null) {
      return sql`${columnSql} IS NULL`;
    }
    return sql`${columnSql} = ${value}`;
  });

  let query = sql`SELECT * FROM ${sql.raw(entityTableSql(entityName))}`;
  if (whereClauses.length > 0) {
    query = sql`${query} WHERE ${sql.join(whereClauses, sql` AND `)}`;
  }

  query = sql`${query} ORDER BY ${sql.raw(quoteIdentifier(options.sortColumn))} ${sql.raw(options.order)} LIMIT ${options.limit}`;
  return db.all<RowRecord>(query);
}

export async function listRows(entityName: string, options: ListRowsOptions = {}) {
  await requireEntityByName(entityName);

  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const normalized = validateListRowsOptions(columns, options);
  return listRowRecords(entityName, normalized);
}

export async function listRowsFromQuery(
  entityName: string,
  searchParams: URLSearchParams,
  query: ListRowsQuery,
) {
  await requireEntityByName(entityName);

  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const normalized = parseListRowsQueryParams(columns, searchParams, query);
  return listRowRecords(entityName, normalized);
}

async function findExternalRowId(externalKey: ExternalKey): Promise<number | null> {
  const db = getDb();
  const records = await db
    .select()
    .from(integrationExternalIds)
    .where(
      and(
        eq(integrationExternalIds.integrationId, externalKey.integrationId),
        eq(integrationExternalIds.externalKind, externalKey.externalKind),
        eq(integrationExternalIds.externalId, externalKey.externalId),
      ),
    )
    .limit(1);

  return records.at(0)?.rowId ?? null;
}

async function writeNewRows(
  entityName: string,
  rows: RowValues[],
  { externalKey, ...options }: RowMutationOptions,
): Promise<RowRecord[]> {
  const { entity, columns, foreignKeys } = await loadRowMutationContext(entityName);
  assertEntityRowsMutable(entity, options);
  const normalized = await validateRowsForInsert(columns, foreignKeys, rows);
  if (normalized.length === 0) {
    return [];
  }

  // Ids are chosen here instead of by SQLite, so that events can carry the complete row.
  const nextId = await getNextRowId(entityName);
  const columnNames = columns.map((column) => column.name);
  const newRows = normalized.map((values, index): SavedRow => {
    const cells = columnNames.map(
      (name) => [name, Object.hasOwn(values, name) ? values[name] : null] as const,
    );
    return { ...Object.fromEntries(cells), id: nextId + index };
  });
  const valueGroups = newRows.map(
    (row) =>
      sql`(${sql.join(
        columnNames.map((name) => sql`${row[name]}`),
        sql`, `,
      )})`,
  );

  return writeWithEvents(
    sql`INSERT INTO ${sql.raw(entityTableSql(entityName))} (${sql.raw(columnNames.map((name) => quoteIdentifier(name)).join(", "))}) VALUES ${sql.join(valueGroups, sql`, `)} RETURNING *`,
    newRows.map((row) => createRowEvent("row.created", entityName, row, externalKey)),
    externalKey
      ? newRows.map(({ id }) =>
          getDb()
            .insert(integrationExternalIds)
            .values({ ...externalKey, entityName, rowId: id }),
        )
      : [],
  );
}

async function writeRowChanges(
  entityName: string,
  rowId: number,
  values: RowValues,
  { externalKey, ...options }: RowMutationOptions,
): Promise<RowRecord> {
  const { entity, columns, foreignKeys } = await loadRowMutationContext(entityName);
  assertEntityRowsMutable(entity, options);

  const changes = validatePartialRowValues(columns, values);
  await assertForeignKeyTargetsExist(changes, foreignKeys);

  const current = await getRowRecord(entityName, rowId);
  if (!current) {
    throw new AppError(`Row with id ${rowId} not found`, "row_not_found", 404);
  }

  const setClauses = Object.entries(changes).map(
    ([column, value]) => sql`${sql.raw(quoteIdentifier(column))} = ${value}`,
  );
  const [row] = await writeWithEvents(
    sql`UPDATE ${sql.raw(entityTableSql(entityName))} SET ${sql.join(setClauses, sql`, `)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} RETURNING *`,
    [createRowEvent("row.updated", entityName, { ...current, ...changes, id: rowId }, externalKey)],
  );
  if (!row) {
    throw new AppError("Row was updated but could not be loaded", "internal_error", 500);
  }
  return row;
}

async function writeRowDeletion(
  entityName: string,
  row: SavedRow,
  externalKey?: ExternalKey,
): Promise<void> {
  await writeWithEvents(
    sql`DELETE FROM ${sql.raw(entityTableSql(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${row.id} RETURNING *`,
    [createRowEvent("row.deleted", entityName, row, externalKey)],
    [
      getDb()
        .delete(integrationExternalIds)
        .where(
          and(
            eq(integrationExternalIds.entityName, entityName),
            eq(integrationExternalIds.rowId, row.id),
          ),
        ),
    ],
  );
}

export async function insertRows(entityName: string, rows: RowValues[]): Promise<RowRecord[]> {
  return oneAtATime(() => writeNewRows(entityName, rows, {}));
}

export async function updateRow(
  entityName: string,
  rowId: number,
  values: RowValues,
): Promise<RowRecord> {
  return oneAtATime(() => writeRowChanges(entityName, rowId, values, {}));
}

/** Writes the row for an item of an integration: a new one, or the one it made before. */
export async function upsertRow(
  entityName: string,
  values: RowValues,
  externalKey: ExternalKey,
): Promise<UpsertRowResult> {
  const options = { allowIntegrationManaged: true, externalKey };

  return oneAtATime(async () => {
    const existingRowId = await findExternalRowId(externalKey);
    if (existingRowId !== null) {
      const row = await writeRowChanges(entityName, existingRowId, values, options);
      return { row, created: false };
    }

    const [row] = await writeNewRows(entityName, [values], options);
    if (!row) {
      throw new AppError("Row was created but could not be loaded", "internal_error", 500);
    }
    return { row, created: true };
  });
}

export async function deleteRow(entityName: string, rowId: number): Promise<RowRecord> {
  return oneAtATime(async () => {
    const entity = await requireEntityByName(entityName);
    assertEntityRowsMutable(entity);

    const row = await getRowRecord(entityName, rowId);
    if (!row) {
      throw new AppError(`Row with id ${rowId} not found`, "row_not_found", 404);
    }

    await assertNoInboundReferences(entityName, rowId);
    await writeRowDeletion(entityName, row);
    return row;
  });
}

export async function deleteRowByExternalKey(
  entityName: string,
  externalKey: ExternalKey,
): Promise<boolean> {
  return oneAtATime(async () => {
    const rowId = await findExternalRowId(externalKey);
    const row = rowId === null ? undefined : await getRowRecord(entityName, rowId);
    if (!row) {
      return false;
    }

    await writeRowDeletion(entityName, row, externalKey);
    return true;
  });
}
