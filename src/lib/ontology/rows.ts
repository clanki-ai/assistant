import { sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";

import { quoteIdentifier } from "./ddl.ts";
import { OntologyError } from "./errors.ts";
import { getEntityByName } from "./entities.ts";
import { listLinks } from "./links.ts";
import {
  parseListRowsQueryParams,
  validateListRowsOptions,
  type NormalizedListRowsOptions,
} from "./row-query.ts";
import {
  validateAndNormalizeRowValues,
  validatePartialRowValues,
  type RowRecord,
  type TableColumnInfo,
} from "./row-validation.ts";
import type { ListRowsOptions, ListRowsQuery, RowValues } from "./types.ts";

type ForeignKeyConstraint = {
  columnName: string;
  targetEntity: string;
};

async function prepareRowInsert(entityName: string) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new OntologyError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const columns = await getTableColumns(entityName);
  const links = await listLinks();
  const foreignKeys = links.flatMap((link) =>
    link.source === entityName && link.target
      ? [{ columnName: link.columnName, targetEntity: link.target }]
      : [],
  );

  return { columns, foreignKeys };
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
      if (error instanceof OntologyError) {
        throw new OntologyError(`Row ${index + 1}: ${error.message}`, error.code, error.status);
      }
      throw error;
    }
  }

  return normalized;
}

type PragmaColumnRow = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
};

async function getTableColumns(entityName: string): Promise<TableColumnInfo[]> {
  const db = getDb();
  const rows = await db.all<PragmaColumnRow>(
    sql.raw(`PRAGMA table_info(${quoteIdentifier(entityName)})`),
  );

  return rows.map((row) => ({
    name: row.name,
    sqlType: row.type,
    notNull: row.notnull === 1,
    defaultValue: row.dflt_value,
    primaryKey: row.pk === 1,
  }));
}

async function assertForeignKeyTargetsExist(
  values: RowRecord,
  foreignKeys: ForeignKeyConstraint[],
) {
  const db = getDb();

  for (const foreignKey of foreignKeys) {
    const value = values[foreignKey.columnName];
    if (value === undefined || value === null) {
      continue;
    }

    const [target] = await db.all<{ found: number }>(
      sql`SELECT 1 as found FROM ${sql.raw(quoteIdentifier(foreignKey.targetEntity))} WHERE ${sql.raw(quoteIdentifier("id"))} = ${value} LIMIT 1`,
    );

    if (!target) {
      throw new OntologyError(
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
    const [row] = await db.all<RowRecord>(
      sql.raw(`INSERT INTO ${quoteIdentifier(entityName)} DEFAULT VALUES RETURNING *`),
    );
    return row;
  }

  const columnSql = columns.map(quoteIdentifier).join(", ");
  const valueFragments = columns.map((column) => sql`${values[column]}`);
  const [row] = await db.all<RowRecord>(
    sql`INSERT INTO ${sql.raw(quoteIdentifier(entityName))} (${sql.raw(columnSql)}) VALUES (${sql.join(valueFragments, sql`, `)}) RETURNING *`,
  );

  return row;
}

async function insertRowRecords(entityName: string, rows: RowRecord[]): Promise<RowRecord[]> {
  const inserted: RowRecord[] = [];

  for (const values of rows) {
    const row = await insertRowRecord(entityName, values);
    if (!row) {
      throw new OntologyError("Row was inserted but could not be loaded", "internal_error", 500);
    }
    inserted.push(row);
  }

  return inserted;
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

  const [row] = await db.all<RowRecord>(
    sql`UPDATE ${sql.raw(quoteIdentifier(entityName))} SET ${sql.join(setClauses, sql`, `)} WHERE ${sql.raw(quoteIdentifier("id"))} = ${rowId} RETURNING *`,
  );

  return row;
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
    throw new OntologyError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const columns = await getTableColumns(entityName);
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
    throw new OntologyError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const columns = await getTableColumns(entityName);
  const normalized = parseListRowsQueryParams(columns, searchParams, query);
  return listRowRecords(entityName, normalized);
}

export async function insertRow(entityName: string, values: RowValues) {
  const { columns, foreignKeys } = await prepareRowInsert(entityName);
  const [normalized] = await validateRowsForInsert(columns, foreignKeys, [values]);
  const row = await insertRowRecord(entityName, normalized);
  if (!row) {
    throw new OntologyError("Row was inserted but could not be loaded", "internal_error", 500);
  }

  return row;
}

export async function insertRows(entityName: string, rows: RowValues[]) {
  const { columns, foreignKeys } = await prepareRowInsert(entityName);
  const normalized = await validateRowsForInsert(columns, foreignKeys, rows);
  return insertRowRecords(entityName, normalized);
}

export async function updateRow(entityName: string, rowId: number, values: RowValues) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    throw new OntologyError(`Entity "${entityName}" not found`, "entity_not_found", 404);
  }

  const columns = await getTableColumns(entityName);
  const links = await listLinks();
  const foreignKeys = links.flatMap((link) =>
    link.source === entityName && link.target
      ? [{ columnName: link.columnName, targetEntity: link.target }]
      : [],
  );

  const normalized = validatePartialRowValues(columns, values);
  await assertForeignKeyTargetsExist(normalized, foreignKeys);

  const row = await updateRowRecord(entityName, rowId, normalized);
  if (!row) {
    throw new OntologyError(`Row with id ${rowId} not found`, "row_not_found", 404);
  }

  return row;
}
