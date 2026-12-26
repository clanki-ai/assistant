import { asc, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import {
  isCoreTypeName,
  type CreateEntityInput,
  type EntityColumn,
  type UpdateEntityInput,
} from "@clanki/contracts/ontology/types";
import { ontologyEntities, ontologyLinks } from "@clanki/db/schema";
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

class ColumnExists extends AppError {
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

const hasRows = (entityName: string) =>
  Effect.map(
    query((db) => db.all(sql.raw(`SELECT 1 FROM ${entityTableSql(entityName)} LIMIT 1`))),
    (rows) => rows.length > 0,
  );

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

const duplicateColumn = (name: string) =>
  new InvalidEntity(`Duplicate column "${name}"`, "duplicate_column");

export const createEntity = Effect.fnUntraced(function* (
  input: CreateEntityInput,
  options: CreateEntityOptions = {},
) {
  if (yield* getEntityByName(input.name)) {
    return yield* Effect.fail(new EntityExists(input.name));
  }

  if (!options.managedBy && isCoreTypeName(input.name)) {
    return yield* Effect.fail(
      new InvalidEntity(`Entity "${input.name}" is reserved for integrations`, "reserved_entity"),
    );
  }

  const columnNames = new Set<string>();
  for (const column of input.columns) {
    if (columnNames.has(column.name)) {
      return yield* Effect.fail(duplicateColumn(column.name));
    }
    columnNames.add(column.name);
  }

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

export const updateEntity = Effect.fnUntraced(function* (input: UpdateEntityInput) {
  const entity = yield* requireEntityByName(input.name);

  const existingColumns = yield* getEntityColumns(entity.name);
  const linkRows = yield* query((db) =>
    db
      .select({ columnName: ontologyLinks.columnName })
      .from(ontologyLinks)
      .where(eq(ontologyLinks.sourceEntityId, entity.id)),
  );
  const existingColumnNames = new Set([
    ...existingColumns.map((column) => column.name),
    ...linkRows.map((link) => link.columnName),
  ]);

  const newColumnNames = new Set<string>();
  for (const column of input.addColumns) {
    if (column.name === "id") {
      return yield* Effect.fail(new InvalidEntity('Column "id" is reserved', "reserved_column"));
    }

    if (newColumnNames.has(column.name)) {
      return yield* Effect.fail(duplicateColumn(column.name));
    }
    newColumnNames.add(column.name);

    if (existingColumnNames.has(column.name)) {
      return yield* Effect.fail(new ColumnExists(column.name, input.name));
    }
  }

  const required = input.addColumns.find((column) => column.required);
  if (required && (yield* hasRows(entity.name))) {
    return yield* Effect.fail(
      new InvalidEntity(
        `Cannot add required column "${required.name}" to "${input.name}" because the table already has rows`,
        "unsupported_modification",
      ),
    );
  }

  const [firstColumn, ...remainingColumns] = input.addColumns;
  if (!firstColumn) {
    return yield* Effect.fail(
      new InvalidEntity("At least one column is required", "missing_column"),
    );
  }

  yield* query((db) =>
    db.batch([
      db.run(sql.raw(buildAddColumnSql(entity.name, firstColumn))),
      ...remainingColumns.map((column) => db.run(sql.raw(buildAddColumnSql(entity.name, column)))),
    ]),
  );
  return yield* withColumns(entity);
});

export const markEntityManagedBy = Effect.fnUntraced(function* (
  entityName: string,
  managedBy: string,
  contractVersion: number,
) {
  const entity = yield* requireEntityByName(entityName);
  yield* query((db) =>
    db
      .update(ontologyEntities)
      .set({ managedBy, contractVersion })
      .where(eq(ontologyEntities.id, entity.id)),
  );
});
