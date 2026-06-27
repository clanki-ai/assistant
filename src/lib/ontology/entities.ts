import { and, asc, eq, sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { ontologyEntities, ontologyEntityColumns, ontologyLinks } from "#/db/schema.ts";

import { isIntegrationReservedEntityName } from "#/lib/integrations/reserved-names.ts";

import { buildAddColumnSql, buildCreateTableSql, quoteIdentifier } from "./ddl.ts";
import { AppError } from "#/lib/errors.ts";
import { getEntityColumns } from "./introspect.ts";
import type {
  ColumnDescription,
  CreateEntityInput,
  EntityColumn,
  UpdateEntityInput,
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
  description: string | null;
  managedBy: string | null;
  contractVersion: number | null;
  createdAt: Date;
  columns: EntityColumn[];
};

export type CreateEntityOptions = {
  managedBy?: string;
  contractVersion?: number;
};

async function persistColumnDescriptions(
  db: ReturnType<typeof getDb>,
  entityId: number,
  entries: ColumnDescription[],
) {
  for (const entry of entries) {
    if (entry.description === null) {
      await db
        .delete(ontologyEntityColumns)
        .where(
          and(
            eq(ontologyEntityColumns.entityId, entityId),
            eq(ontologyEntityColumns.columnName, entry.name),
          ),
        );
      continue;
    }

    await db
      .insert(ontologyEntityColumns)
      .values({
        entityId,
        columnName: entry.name,
        description: entry.description,
      })
      .onConflictDoUpdate({
        target: [ontologyEntityColumns.entityId, ontologyEntityColumns.columnName],
        set: { description: entry.description },
      });
  }
}

function collectColumnDescriptions(columns: EntityColumn[]): ColumnDescription[] {
  return columns
    .filter((column) => column.description !== undefined)
    .map((column) => ({ name: column.name, description: column.description ?? null }));
}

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

  if (!options.managedBy && isIntegrationReservedEntityName(input.name)) {
    throw new AppError(
      `Entity "${input.name}" is reserved for integrations`,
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
      description: input.description ?? null,
      managedBy: options.managedBy ?? null,
      contractVersion: options.contractVersion ?? null,
    }),
    db.run(sql.raw(createTableSql)),
  ]);

  const entity = await getEntityByName(input.name);
  if (!entity) {
    throw new AppError("Entity was created but could not be loaded", "internal_error", 500);
  }

  await persistColumnDescriptions(db, entity.id, collectColumnDescriptions(input.columns));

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

  const addColumns = input.addColumns ?? [];
  const newColumnNames = new Set<string>();
  for (const column of addColumns) {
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

  if (addColumns.length > 0) {
    const rowCount = await getTableRowCount(entity.name);
    if (rowCount > 0) {
      for (const column of addColumns) {
        if (column.required) {
          throw new AppError(
            `Cannot add required column "${column.name}" to "${input.name}" because the table already has rows`,
            "unsupported_modification",
            400,
          );
        }
      }
    }
  }

  const setColumnDescriptions = input.setColumnDescriptions ?? [];
  const describableColumnNames = new Set([...reservedColumnNames, ...newColumnNames]);
  for (const entry of setColumnDescriptions) {
    if (!describableColumnNames.has(entry.name)) {
      throw new AppError(
        `Column "${entry.name}" does not exist on "${input.name}"`,
        "column_not_found",
        404,
      );
    }
  }

  if (addColumns.length > 0) {
    const [firstColumn, ...remainingColumns] = addColumns;
    await db.batch([
      db.run(sql.raw(buildAddColumnSql(entity.name, firstColumn))),
      ...remainingColumns.map((column) => db.run(sql.raw(buildAddColumnSql(entity.name, column)))),
    ]);
  }

  if (input.description !== undefined) {
    await db
      .update(ontologyEntities)
      .set({ description: input.description })
      .where(eq(ontologyEntities.id, entity.id));
  }

  await persistColumnDescriptions(db, entity.id, [
    ...collectColumnDescriptions(addColumns),
    ...setColumnDescriptions,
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

export async function setEntityMetadata(
  entityName: string,
  metadata: { description?: string | null; columns?: ColumnDescription[] },
) {
  const db = getDb();
  const entity = await requireEntityByName(entityName);

  if (metadata.description !== undefined) {
    await db
      .update(ontologyEntities)
      .set({ description: metadata.description })
      .where(eq(ontologyEntities.id, entity.id));
  }

  if (metadata.columns && metadata.columns.length > 0) {
    await persistColumnDescriptions(db, entity.id, metadata.columns);
  }

  return getEntityWithColumns(entityName);
}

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
