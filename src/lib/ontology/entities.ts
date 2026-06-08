import { asc, eq, sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { ontologyEntities } from "#/db/schema.ts";

import { buildCreateTableSql } from "./ddl.ts";
import { OntologyError } from "./errors.ts";
import { getEntityColumns } from "./introspect.ts";
import type { CreateEntityInput, EntityColumn } from "./types.ts";

export type EntityWithColumns = {
  id: number;
  name: string;
  createdAt: Date;
  columns: EntityColumn[];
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
  const [entity] = await db
    .select()
    .from(ontologyEntities)
    .where(eq(ontologyEntities.name, name))
    .limit(1);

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

export async function createEntity(input: CreateEntityInput) {
  const db = getDb();

  const existing = await getEntityByName(input.name);
  if (existing) {
    throw new OntologyError(`Entity "${input.name}" already exists`, "entity_exists", 409);
  }

  const columnNames = new Set<string>();
  for (const column of input.columns) {
    if (columnNames.has(column.name)) {
      throw new OntologyError(`Duplicate column "${column.name}"`, "duplicate_column", 400);
    }
    columnNames.add(column.name);
  }

  const createTableSql = buildCreateTableSql(input.name, input.columns);

  await db.batch([
    db.insert(ontologyEntities).values({ name: input.name }),
    db.run(sql.raw(createTableSql)),
  ]);

  const entity = await getEntityByName(input.name);
  if (!entity) {
    throw new OntologyError("Entity was created but could not be loaded", "internal_error", 500);
  }

  return {
    ...entity,
    columns: await getEntityColumns(db, entity.name),
  };
}
