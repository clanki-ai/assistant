import { asc, eq, sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { isInternalTableName } from "#/db/internal-tables.ts";
import { ontologyEntities, ontologyLinks } from "#/db/schema.ts";

import { buildAddColumnSql, buildCreateTableSql, quoteIdentifier } from "./ddl.ts";
import { AppError } from "#/lib/errors.ts";
import { getEntityColumns } from "./introspect.ts";
import {
  isCoreTypeName,
  type CreateEntityInput,
  type EntityColumn,
  type UpdateEntityInput,
} from "./types.ts";

type TableCountRow = {
  count: number;
};

async function getTableRowCount(tableName: string): Promise<number> {
  const db = getDb();
  const rows = await db.all<TableCountRow>(
    sql.raw(`SELECT COUNT(*) as count FROM ${quoteIdentifier(tableName)}`),
  );

  return rows.at(0)?.count ?? 0;
}

export type EntityWithColumns = {
  id: number;
  name: string;
  managedBy: string | null;
  contractVersion: number | null;
  createdAt: Date;
  columns: EntityColumn[];
};

export type CreateEntityOptions = {
  managedBy?: string;
  contractVersion?: number;
};

export async function listEntities(): Promise<EntityWithColumns[]> {
  const db = getDb();
  const entities = await db.select().from(ontologyEntities).orderBy(asc(ontologyEntities.name));

  return Promise.all(
    entities.map(async (entity) => ({
      ...entity,
      columns: await getEntityColumns(db, entity.name),
    })),
  );
}

export async function getEntityByName(name: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(ontologyEntities)
    .where(eq(ontologyEntities.name, name))
    .limit(1);

  return rows.at(0);
}

export async function requireEntityByName(name: string) {
  const entity = await getEntityByName(name);
  if (!entity) {
    throw new AppError(`Entity "${name}" not found`, "entity_not_found", 404);
  }

  return entity;
}

export async function getEntityWithColumns(name: string): Promise<EntityWithColumns | null> {
  const entity = await getEntityByName(name);
  if (!entity) {
    return null;
  }

  const db = getDb();
  return {
    ...entity,
    columns: await getEntityColumns(db, entity.name),
  };
}

export async function createEntity(input: CreateEntityInput, options: CreateEntityOptions = {}) {
  const db = getDb();

  const existing = await getEntityByName(input.name);
  if (existing) {
    throw new AppError(`Entity "${input.name}" already exists`, "entity_exists", 409);
  }

  if (!options.managedBy && isCoreTypeName(input.name)) {
    throw new AppError(
      `Entity "${input.name}" is reserved for integrations`,
      "reserved_entity",
      400,
    );
  }

  if (isInternalTableName(input.name)) {
    throw new AppError(
      `Entity name "${input.name}" is used by the app itself`,
      "reserved_entity",
      400,
    );
  }

  const columnNames = new Set<string>();
  for (const column of input.columns) {
    if (columnNames.has(column.name)) {
      throw new AppError(`Duplicate column "${column.name}"`, "duplicate_column", 400);
    }
    columnNames.add(column.name);
  }

  const createTableSql = buildCreateTableSql(input.name, input.columns);

  await db.batch([
    db.insert(ontologyEntities).values({
      name: input.name,
      managedBy: options.managedBy ?? null,
      contractVersion: options.contractVersion ?? null,
    }),
    db.run(sql.raw(createTableSql)),
  ]);

  const entity = await getEntityByName(input.name);
  if (!entity) {
    throw new AppError("Entity was created but could not be loaded", "internal_error", 500);
  }

  return {
    ...entity,
    columns: await getEntityColumns(db, entity.name),
  };
}

export async function updateEntity(input: UpdateEntityInput) {
  const db = getDb();

  const entity = await requireEntityByName(input.name);

  const existingColumns = await getEntityColumns(db, entity.name);
  const existingColumnNames = new Set(existingColumns.map((column) => column.name));

  const linkRows = await db
    .select({ columnName: ontologyLinks.columnName })
    .from(ontologyLinks)
    .where(eq(ontologyLinks.sourceEntityId, entity.id));

  const reservedColumnNames = new Set([
    ...existingColumnNames,
    ...linkRows.map((link) => link.columnName),
  ]);

  const newColumnNames = new Set<string>();
  for (const column of input.addColumns) {
    if (column.name === "id") {
      throw new AppError('Column "id" is reserved', "reserved_column", 400);
    }

    if (newColumnNames.has(column.name)) {
      throw new AppError(`Duplicate column "${column.name}"`, "duplicate_column", 400);
    }
    newColumnNames.add(column.name);

    if (reservedColumnNames.has(column.name)) {
      throw new AppError(
        `Column "${column.name}" already exists on "${input.name}"`,
        "column_exists",
        409,
      );
    }
  }

  const rowCount = await getTableRowCount(entity.name);
  if (rowCount > 0) {
    for (const column of input.addColumns) {
      if (column.required) {
        throw new AppError(
          `Cannot add required column "${column.name}" to "${input.name}" because the table already has rows`,
          "unsupported_modification",
          400,
        );
      }
    }
  }

  const [firstColumn, ...remainingColumns] = input.addColumns;

  await db.batch([
    db.run(sql.raw(buildAddColumnSql(entity.name, firstColumn))),
    ...remainingColumns.map((column) => db.run(sql.raw(buildAddColumnSql(entity.name, column)))),
  ]);

  const updated = await getEntityByName(input.name);
  if (!updated) {
    throw new AppError("Entity was updated but could not be loaded", "internal_error", 500);
  }

  return {
    ...updated,
    columns: await getEntityColumns(db, updated.name),
  };
}

/**
 * Gives an entity that exists to an integration.
 *
 * @public For the next integration. There is none now.
 */
export async function markEntityManagedBy(
  entityName: string,
  managedBy: string,
  contractVersion: number,
) {
  const db = getDb();
  const entity = await requireEntityByName(entityName);

  await db
    .update(ontologyEntities)
    .set({ managedBy, contractVersion })
    .where(eq(ontologyEntities.id, entity.id));

  return getEntityWithColumns(entityName);
}
