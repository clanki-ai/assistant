import { asc, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type {
  CreateEntityInput,
  EntityColumn,
  UpdateEntityInput,
} from "@clanki/contracts/ontology/types";
import { ontologyEntities } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { buildAddColumnSql, buildCreateTableSql, entityTableSql } from "./ddl.ts";
import { getEntityColumns } from "./introspect.ts";

export class EntityNotFound extends AppError {
  readonly _tag = "EntityNotFound";

  constructor(message: string) {
    super(message, "entity_not_found", 404);
  }
}

class EntityExists extends AppError {
  readonly _tag = "EntityExists";

  constructor(name: string) {
    super(`Entity "${name}" already exists`, "entity_exists", 409);
  }
}

export class ColumnExists extends AppError {
  readonly _tag = "ColumnExists";

  constructor(columnName: string, entityName: string) {
    super(`Column "${columnName}" already exists on "${entityName}"`, "column_exists", 409);
  }
}

/** The entity cannot be made or changed like this. The code says why. */
class InvalidEntity extends AppError {
  readonly _tag = "InvalidEntity";

  constructor(message: string, code: string) {
    super(message, code, 400);
  }
}

/** SQLite cannot add a required column to a table with rows, because they have no value for it. */
export const refuseRequiredColumnWithRows = Effect.fnUntraced(function* (
  entityName: string,
  columnName: string,
) {
  const rows = yield* query((db) =>
    db.all(sql.raw(`SELECT 1 FROM ${entityTableSql(entityName)} LIMIT 1`)),
  );
  if (rows.length > 0) {
    return yield* Effect.fail(
      new InvalidEntity(
        `Cannot add required column "${columnName}" to "${entityName}" because the table already has rows`,
        "unsupported_modification",
      ),
    );
  }
});

export type EntityWithColumns = typeof ontologyEntities.$inferSelect & { columns: EntityColumn[] };

export type CreateEntityOptions = {
  managedBy?: string;
  contractVersion?: number;
};

const withColumns = (entity: typeof ontologyEntities.$inferSelect) =>
  Effect.map(getEntityColumns(entity.name), (columns): EntityWithColumns => ({
    ...entity,
    columns,
  }));

export const listEntities = Effect.fnUntraced(function* () {
  const entities = yield* query((db) =>
    db.select().from(ontologyEntities).orderBy(asc(ontologyEntities.name)),
  );
  return yield* Effect.forEach(entities, withColumns);
});

export const getEntityByName = (name: string) =>
  Effect.map(
    query((db) =>
      db.select().from(ontologyEntities).where(eq(ontologyEntities.name, name)).limit(1),
    ),
    (rows) => rows.at(0),
  );

export const requireEntityByName = Effect.fnUntraced(function* (name: string) {
  return (
    (yield* getEntityByName(name)) ??
    (yield* Effect.fail(new EntityNotFound(`Entity "${name}" not found`)))
  );
});

const checkNewColumnNames = Effect.fnUntraced(function* (columns: readonly EntityColumn[]) {
  const names = new Set<string>();
  for (const { name } of columns) {
    if (name === "id") {
      return yield* Effect.fail(new InvalidEntity('Column "id" is reserved', "reserved_column"));
    }
    if (names.has(name)) {
      return yield* Effect.fail(
        new InvalidEntity(`Duplicate column "${name}"`, "duplicate_column"),
      );
    }
    names.add(name);
  }
});

export const createEntity = Effect.fnUntraced(function* (
  input: CreateEntityInput,
  options: CreateEntityOptions = {},
) {
  if (yield* getEntityByName(input.name)) {
    return yield* Effect.fail(new EntityExists(input.name));
  }

  yield* checkNewColumnNames(input.columns);

  const [[entity]] = yield* query((db) =>
    db.batch([
      db
        .insert(ontologyEntities)
        .values({
          name: input.name,
          managedBy: options.managedBy ?? null,
          contractVersion: options.contractVersion ?? null,
        })
        .returning(),
      db.run(sql.raw(buildCreateTableSql(input.name, input.columns))),
    ]),
  );
  if (!entity) {
    return yield* Effect.die(new Error("The entity was not returned after it was created"));
  }
  return yield* withColumns(entity);
});

/** Adds columns, all or none, without a check that they fit the entity. */
export const addColumns = (entityName: string, columns: readonly EntityColumn[]) =>
  query(async (db) => {
    const [first, ...rest] = columns.map((column) =>
      db.run(sql.raw(buildAddColumnSql(entityName, column))),
    );
    if (first) {
      await db.batch([first, ...rest]);
    }
  });

export const updateEntity = Effect.fnUntraced(function* (input: UpdateEntityInput) {
  const entity = yield* requireEntityByName(input.name);

  yield* checkNewColumnNames(input.addColumns);
  const existingColumns = yield* getEntityColumns(entity.name);
  const existingColumnNames = new Set(existingColumns.map((column) => column.name));
  const existing = input.addColumns.find((column) => existingColumnNames.has(column.name));
  if (existing) {
    return yield* Effect.fail(new ColumnExists(existing.name, input.name));
  }

  const required = input.addColumns.find((column) => column.required);
  if (required) {
    yield* refuseRequiredColumnWithRows(entity.name, required.name);
  }

  yield* addColumns(entity.name, input.addColumns);
  return yield* withColumns(entity);
});

export const markEntityManagedBy = (
  entityName: string,
  managedBy: string,
  contractVersion: number,
) =>
  query((db) =>
    db
      .update(ontologyEntities)
      .set({ managedBy, contractVersion })
      .where(eq(ontologyEntities.name, entityName)),
  );
