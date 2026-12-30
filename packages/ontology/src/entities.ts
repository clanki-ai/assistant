import { and, asc, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type {
  ColumnRecord,
  CreateEntityInput,
  EntityColumn,
  UpdateEntityInput,
} from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { type Database, query } from "@clanki/db/service";
import { announce } from "@clanki/db/changes";
import { entityNameInSql, quoteIdentifier } from "@clanki/db/raw-sql";
import { ontologyColumns, ontologyEntities } from "@clanki/db/schema";

import {
  buildAddColumnSql,
  buildChangeColumnTypeSql,
  buildCreateIndexSql,
  buildCreateTableSql,
} from "./ddl.ts";
import { getEntityColumns } from "./introspect.ts";
import { isInReach, type Reach } from "./reach.ts";

export class EntityNotFound extends AppError {
  readonly _tag = "EntityNotFound";

  constructor(message: string) {
    super(message, "entity_not_found", 404);
  }
}

class EntityExists extends AppError {
  readonly _tag = "EntityExists";

  constructor(name: string) {
    super(`Table "${name}" already exists`, "entity_exists", 409);
  }
}

export class ColumnExists extends AppError {
  readonly _tag = "ColumnExists";

  constructor(columnName: string, entityName: string) {
    super(`Column "${columnName}" already exists on "${entityName}"`, "column_exists", 409);
  }
}

class InvalidEntity extends AppError {
  readonly _tag = "InvalidEntity";

  constructor(message: string, code: string) {
    super(message, code, 400);
  }
}

/** SQLite cannot add one to a table with rows, and an integration would not know to fill it. */
export const refuseRequiredColumn = Effect.fnUntraced(function* (
  { name: entityName, tableName, managedBy }: typeof ontologyEntities.$inferSelect,
  columnName: string,
) {
  if (managedBy) {
    return yield* Effect.fail(
      new InvalidEntity(
        `Cannot add required column "${columnName}" to "${entityName}" because the integration "${managedBy}" adds its rows`,
        "unsupported_modification",
      ),
    );
  }
  const rows = yield* query((db) =>
    db.all(sql.raw(`SELECT 1 FROM ${quoteIdentifier(tableName)} LIMIT 1`)),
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

export type EntityWithColumns = Omit<typeof ontologyEntities.$inferSelect, "tableName"> & {
  columns: ColumnRecord[];
};

export type CreateEntityOptions = {
  managedBy?: string;
  contractVersion?: number;
  /** The columns that get an index. Links have one without this. */
  indexes?: readonly string[];
};

const withColumns = ({ tableName: _tableName, ...entity }: typeof ontologyEntities.$inferSelect) =>
  Effect.map(getEntityColumns(entity.name), (columns): EntityWithColumns => ({
    ...entity,
    columns,
  }));

export const listEntities = Effect.fnUntraced(function* (reach: Reach = "everything") {
  const entities = yield* query((db) =>
    db
      .select()
      .from(ontologyEntities)
      .where(isInReach(db, reach))
      .orderBy(asc(ontologyEntities.name)),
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

/** By the integration and not by name, because the user can have a table with any name. */
export const findManagedEntity = (managedBy: string) =>
  Effect.map(
    query((db) =>
      db.select().from(ontologyEntities).where(eq(ontologyEntities.managedBy, managedBy)).limit(1),
    ),
    (rows) => rows.at(0),
  );

/** Says the same of a table out of reach as of one that does not exist. */
export const requireEntityByName = Effect.fnUntraced(function* (
  name: string,
  reach: Reach = "everything",
) {
  const [entity] = yield* query((db) =>
    db
      .select()
      .from(ontologyEntities)
      .where(and(eq(ontologyEntities.name, name), isInReach(db, reach))),
  );
  return entity ?? (yield* Effect.fail(new EntityNotFound(`Table "${name}" not found`)));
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

const describeColumn = (
  db: Database,
  entityName: string,
  column: { name: string; description?: string | undefined; isManaged?: boolean },
) => {
  const { name, description = null, isManaged } = column;
  return db
    .insert(ontologyColumns)
    .values({
      entityId: sql`(SELECT id FROM ${ontologyEntities} WHERE name = ${entityName})`,
      name,
      description,
      isManaged,
    })
    .onConflictDoUpdate({
      target: [ontologyColumns.entityId, ontologyColumns.name],
      set: { description, isManaged },
    });
};

export const createEntity = Effect.fnUntraced(function* (
  input: CreateEntityInput,
  options: CreateEntityOptions = {},
) {
  if (yield* getEntityByName(input.name)) {
    return yield* Effect.fail(new EntityExists(input.name));
  }

  yield* checkNewColumnNames(input.columns);

  // Free when the name is, as long as entities keep theirs. If not, nothing is saved.
  const tableName = entityNameInSql(input.name);
  const [[entity]] = yield* query(async (db) => {
    const saved = await db.batch([
      db
        .insert(ontologyEntities)
        .values({
          name: input.name,
          tableName,
          description: input.description ?? null,
          managedBy: options.managedBy ?? null,
          contractVersion: options.contractVersion ?? null,
        })
        .returning(),
      db.run(sql.raw(buildCreateTableSql(tableName, input.columns))),
      ...input.columns.map(({ name, description }) =>
        describeColumn(db, input.name, {
          name,
          description,
          isManaged: options.managedBy !== undefined,
        }),
      ),
      ...(options.indexes ?? []).map((column) =>
        db.run(sql.raw(buildCreateIndexSql(tableName, column))),
      ),
    ]);
    announce([topics.entities]);
    return saved;
  });
  if (!entity) {
    return yield* Effect.die(new Error("The entity was not returned after it was created"));
  }
  return yield* withColumns(entity);
});

/**
 * Gives the table of an integration the descriptions, indexes and types of a newer contract. The values
 * stay as they are, so a new type must store them the same way, as a datetime does with an integer.
 */
export const updateManagedEntity = Effect.fnUntraced(function* (
  { id, name, tableName }: typeof ontologyEntities.$inferSelect,
  { description, columns }: Pick<CreateEntityInput, "description" | "columns">,
  { contractVersion, indexes }: Required<Pick<CreateEntityOptions, "contractVersion" | "indexes">>,
) {
  const types = new Map(columns.map((column) => [column.name, column.type]));
  const retyped = (yield* getEntityColumns(name)).flatMap((column) => {
    const type = types.get(column.name) ?? column.type;
    return type === column.type ? [] : [{ ...column, type }];
  });
  yield* query(async (db) => {
    await db.batch([
      db
        .update(ontologyEntities)
        .set({ description, contractVersion })
        .where(eq(ontologyEntities.id, id)),
      ...columns.map((column) =>
        describeColumn(db, name, {
          name: column.name,
          description: column.description,
          isManaged: true,
        }),
      ),
      ...retyped.map((column) => db.run(sql.raw(buildChangeColumnTypeSql(tableName, column)))),
      ...indexes.map((column) => db.run(sql.raw(buildCreateIndexSql(tableName, column)))),
    ]);
    announce([topics.entities]);
  });
});

class ManagedDescription extends AppError {
  readonly _tag = "ManagedDescription";

  constructor(what: string, managedBy: string) {
    super(
      `The description of ${what} comes from the integration "${managedBy}"`,
      "integration_managed",
      403,
    );
  }
}

const checkDescriptions = Effect.fnUntraced(function* (
  { name, managedBy }: typeof ontologyEntities.$inferSelect,
  columns: readonly ColumnRecord[],
  { description, columnDescriptions }: UpdateEntityInput,
) {
  if (managedBy && description !== undefined) {
    return yield* Effect.fail(new ManagedDescription(`"${name}"`, managedBy));
  }
  for (const columnName of Object.keys(columnDescriptions)) {
    const column = columns.find((candidate) => candidate.name === columnName);
    if (!column) {
      return yield* Effect.fail(
        new InvalidEntity(`Unknown column "${columnName}" on "${name}"`, "unknown_column"),
      );
    }
    if (managedBy && column.isManaged) {
      return yield* Effect.fail(new ManagedDescription(`"${columnName}"`, managedBy));
    }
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
    yield* refuseRequiredColumn(entity, required.name);
  }
  yield* checkDescriptions(entity, existingColumns, input);

  const { description = entity.description } = input;
  yield* query(async (db) => {
    await db.batch([
      db.update(ontologyEntities).set({ description }).where(eq(ontologyEntities.id, entity.id)),
      ...input.addColumns.flatMap((column) => [
        db.run(sql.raw(buildAddColumnSql(entity.tableName, column))),
        describeColumn(db, entity.name, column),
      ]),
      ...Object.entries(input.columnDescriptions).map(([name, text]) =>
        describeColumn(db, entity.name, { name, description: text }),
      ),
    ]);
    announce([topics.entities]);
  });
  return yield* withColumns({ ...entity, description });
});
