import { sql } from "drizzle-orm";
import { and, eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationExternalIds } from "#/db/schema.ts";
import { scheduleOntologyEventDispatch } from "#/lib/automations/events.ts";
import {
  mergeRowWriteContext,
  withRowWriteContextAsync,
} from "#/lib/automations/write-context.ts";

import { quoteIdentifier } from "./ddl.ts";
import { AppError } from "#/lib/errors.ts";
import { getEntityByName } from "./entities.ts";
import { getTableColumns } from "./introspect.ts";
import { listLinks } from "./links.ts";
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
import type { ListRowsOptions, ListRowsQuery, RowValues } from "./types.ts";

type RowMutationOptions = {
  allowIntegrationManaged?: boolean;
};

function assertEntityRowsMutable(
  entity: NonNullable<Awaited<ReturnType<typeof getEntityByName>>>,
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

export type UpsertExternalKey = {
  integrationId: number;
  externalKind: string;
  externalId: string;
};

export type UpsertRowResult = {
  row: RowRecord;
  created: boolean;
};

type ForeignKeyConstraint = {
  columnName: string;
  targetEntity: string;
};

function foreignKeysForEntity(
  links: Awaited<ReturnType<typeof listLinks>>,
  entityName: string,
): ForeignKeyConstraint[] {
  return links.flatMap((link) =>
    link.source === entityName && link.target
      ? [{ columnName: link.columnName, targetEntity: link.target }]
      : [],
  );
}

async function prepareRowInsert(entityName: string) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new AppError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const links = await listLinks();
  const foreignKeys = foreignKeysForEntity(links, entityName);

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
        throw new AppError(`Row ${index + 1}: ${error.message}`, error.code, error.status);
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
      sql`SELECT 1 as found FROM ${sql.raw(quoteIdentifier(foreignKey.targetEntity))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${value} LIMIT 1`,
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

async function insertRowRecord(entityName: string, values: RowRecord): Promise<RowRecord> {
  const db = getDb();
  const columns = Object.keys(values);

  if (columns.length === 0) {
    const rows = await db.all<RowRecord>(
      sql.raw(`INSERT INTO ${quoteIdentifier(entityName)} DEFAULT VALUES RETURNING *`),
    );
    const row = rows.at(0);
    if (!row) {
      throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
    }
    return row;
  }

  const columnSql = columns.map(quoteIdentifier).join(", ");
  const valueFragments = columns.map((column) => sql`${values[column]}`);
  const rows = await db.all<RowRecord>(
    sql`INSERT INTO ${sql.raw(quoteIdentifier(entityName))} (${sql.raw(columnSql)}) VALUES (${sql.join(valueFragments, sql`, `)}) RETURNING *`,
  );
  const row = rows.at(0);
  if (!row) {
    throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
  }

  return row;
}

async function insertRowRecords(entityName: string, rows: RowRecord[]): Promise<RowRecord[]> {
  if (rows.length === 0) {
    return [];
  }

  if (rows.length === 1) {
    return [await insertRowRecord(entityName, rows[0])];
  }

  const columnNames = [...new Set(rows.flatMap((row) => Object.keys(row)))].toSorted();

  if (columnNames.length === 0) {
    return insertDefaultRowRecords(entityName, rows.length);
  }

  const db = getDb();
  const columnSql = columnNames.map(quoteIdentifier).join(", ");
  const valueGroups = rows.map((row) => {
    const valueFragments = columnNames.map((column) =>
      column in row ? sql`${row[column]}` : sql`NULL`,
    );
    return sql`(${sql.join(valueFragments, sql`, `)})`;
  });

  const inserted = await db.all<RowRecord>(
    sql`INSERT INTO ${sql.raw(quoteIdentifier(entityName))} (${sql.raw(columnSql)}) VALUES ${sql.join(valueGroups, sql`, `)} RETURNING *`,
  );

  if (inserted.length !== rows.length) {
    throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
  }

  return inserted;
}

async function insertDefaultRowRecords(entityName: string, count: number): Promise<RowRecord[]> {
  const db = getDb();
  const insertStatements = Array.from({ length: count }, () =>
    db.run(sql.raw(`INSERT INTO ${quoteIdentifier(entityName)} DEFAULT VALUES`)),
  );
  const [first, ...rest] = insertStatements;
  const results = await db.batch([first, ...rest]);

  const rowIds = results.map((result) => {
    const meta = (result as { meta?: { last_row_id?: number } }).meta;
    if (!meta?.last_row_id) {
      throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
    }
    return meta.last_row_id;
  });

  const inserted = await db.all<RowRecord>(
    sql`SELECT * FROM ${sql.raw(quoteIdentifier(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} IN (${sql.join(
      rowIds.map((rowId) => sql`${rowId}`),
      sql`, `,
    )}) ORDER BY ${sql.raw(quoteIdentifier("id"))} ASC`,
  );

  if (inserted.length !== count) {
    throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
  }

  return inserted;
}

async function getRowRecord(entityName: string, rowId: number): Promise<RowRecord | undefined> {
  const db = getDb();
  const rows = await db.all<RowRecord>(
    sql`SELECT * FROM ${sql.raw(quoteIdentifier(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} LIMIT 1`,
  );
  return rows.at(0);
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
      sql`SELECT 1 as found FROM ${sql.raw(quoteIdentifier(link.source))} WHERE ${sql.raw(quoteIdentifier(link.columnName))} = ${rowId} LIMIT 1`,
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

async function updateRowRecord(
  entityName: string,
  rowId: number,
  values: RowRecord,
): Promise<RowRecord | undefined> {
  const db = getDb();
  const columns = Object.keys(values);
  const setClauses = columns.map(
    (column) => sql`${sql.raw(quoteIdentifier(column))} = ${values[column]}`,
  );

  const rows = await db.all<RowRecord>(
    sql`UPDATE ${sql.raw(quoteIdentifier(entityName))} SET ${sql.join(setClauses, sql`, `)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} RETURNING *`,
  );

  return rows.at(0);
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

  let query = sql`SELECT * FROM ${sql.raw(quoteIdentifier(entityName))}`;
  if (whereClauses.length > 0) {
    query = sql`${query} WHERE ${sql.join(whereClauses, sql` AND `)}`;
  }

  query = sql`${query} ORDER BY ${sql.raw(quoteIdentifier(options.sortColumn))} ${sql.raw(options.order)} LIMIT ${options.limit}`;
  return db.all<RowRecord>(query);
}

export async function listRows(entityName: string, options: ListRowsOptions = {}) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new AppError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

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
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new AppError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const normalized = parseListRowsQueryParams(columns, searchParams, query);
  return listRowRecords(entityName, normalized);
}

export async function insertRows(
  entityName: string,
  rows: RowValues[],
  options: RowMutationOptions = {},
) {
  const { entity, columns, foreignKeys } = await prepareRowInsert(entityName);
  assertEntityRowsMutable(entity, options);
  const normalized = await validateRowsForInsert(columns, foreignKeys, rows);
  const inserted = await insertRowRecords(entityName, normalized);

  for (const row of inserted) {
    scheduleOntologyEventDispatch("row.created", entityName, row);
  }

  return inserted;
}

export async function updateRow(
  entityName: string,
  rowId: number,
  values: RowValues,
  options: RowMutationOptions = {},
) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new AppError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  assertEntityRowsMutable(entity, options);

  const db = getDb();
  const columns = await getTableColumns(db, entityName);
  const links = await listLinks();
  const foreignKeys = foreignKeysForEntity(links, entityName);

  const normalized = validatePartialRowValues(columns, values);
  await assertForeignKeyTargetsExist(normalized, foreignKeys);

  const row = await updateRowRecord(entityName, rowId, normalized);
  if (!row) {
    throw new AppError(`Row with id ${rowId} not found`, "row_not_found", 404);
  }

  scheduleOntologyEventDispatch("row.updated", entityName, row);

  return row;
}

export async function findExternalRowId(externalKey: UpsertExternalKey): Promise<number | null> {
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

function requireRowId(row: RowRecord): number {
  const { id } = row;
  if (typeof id !== "number") {
    throw new AppError("Row id must be a number", "internal_error", 500);
  }
  return id;
}

async function saveExternalRowId(
  externalKey: UpsertExternalKey,
  entityName: string,
  rowId: number,
) {
  const db = getDb();
  await db.insert(integrationExternalIds).values({
    integrationId: externalKey.integrationId,
    externalKind: externalKey.externalKind,
    externalId: externalKey.externalId,
    entityName,
    rowId,
  });
}

export async function upsertRow(
  entityName: string,
  values: RowValues,
  externalKey?: UpsertExternalKey,
): Promise<UpsertRowResult> {
  return withRowWriteContextAsync(mergeRowWriteContext({ external: externalKey }), async () => {
    if (externalKey) {
      const existingRowId = await findExternalRowId(externalKey);
      if (existingRowId !== null) {
        const row = await updateRow(entityName, existingRowId, values, {
          allowIntegrationManaged: true,
        });
        return { row, created: false };
      }
    }

    const rows = await insertRows(entityName, [values], { allowIntegrationManaged: true });
    const row = rows.at(0);
    if (!row) {
      throw new AppError("Row was inserted but could not be loaded", "internal_error", 500);
    }

    if (externalKey) {
      await saveExternalRowId(externalKey, entityName, requireRowId(row));
    }

    return { row, created: true };
  });
}

export async function deleteRow(entityName: string, rowId: number) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new AppError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  assertEntityRowsMutable(entity);

  const row = await getRowRecord(entityName, rowId);
  if (!row) {
    throw new AppError(`Row with id ${rowId} not found`, "row_not_found", 404);
  }

  await assertNoInboundReferences(entityName, rowId);

  const db = getDb();
  await db
    .delete(integrationExternalIds)
    .where(
      and(
        eq(integrationExternalIds.entityName, entityName),
        eq(integrationExternalIds.rowId, rowId),
      ),
    );

  await db.run(
    sql`DELETE FROM ${sql.raw(quoteIdentifier(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId}`,
  );

  scheduleOntologyEventDispatch("row.deleted", entityName, row);

  return row;
}

export async function deleteRowByExternalKey(
  entityName: string,
  externalKey: UpsertExternalKey,
): Promise<boolean> {
  const existingRowId = await findExternalRowId(externalKey);
  if (existingRowId === null) {
    return false;
  }

  const db = getDb();
  const existingRows = await db.all<RowRecord>(
    sql`SELECT * FROM ${sql.raw(quoteIdentifier(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${existingRowId} LIMIT 1`,
  );
  const existingRow = existingRows.at(0);

  if (existingRow === undefined) {
    return false;
  }

  await db
    .delete(integrationExternalIds)
    .where(
      and(
        eq(integrationExternalIds.integrationId, externalKey.integrationId),
        eq(integrationExternalIds.externalKind, externalKey.externalKind),
        eq(integrationExternalIds.externalId, externalKey.externalId),
      ),
    );

  await db.run(
    sql`DELETE FROM ${sql.raw(quoteIdentifier(entityName))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${existingRowId}`,
  );

  scheduleOntologyEventDispatch("row.deleted", entityName, existingRow, { external: externalKey });

  return true;
}
