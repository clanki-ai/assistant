import { eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import { linkColumnName, type CreateLinkInput } from "@clanki/contracts/ontology/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { ontologyEntities, ontologyLinks } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { buildAddForeignKeyColumnSql, buildCreateIndexSql } from "./ddl.ts";
import { ColumnExists, EntityNotFound, getEntityByName, refuseRequiredColumn } from "./entities.ts";
import { getEntityColumns } from "./introspect.ts";

class SelfLink extends AppError {
  readonly _tag = "SelfLink";

  constructor() {
    super("Source and target tables must be different", "self_link", 400);
  }
}

class LinkExists extends AppError {
  readonly _tag = "LinkExists";

  constructor({ linkName, source }: CreateLinkInput) {
    super(`Link "${linkName}" already exists on "${source}"`, "link_exists", 409);
  }
}

const sources = alias(ontologyEntities, "sources");
const targets = alias(ontologyEntities, "targets");

export const listLinks = query((db) =>
  db
    .select({
      id: ontologyLinks.id,
      source: sources.name,
      target: targets.name,
      linkName: ontologyLinks.linkName,
      columnName: ontologyLinks.columnName,
      createdAt: ontologyLinks.createdAt,
    })
    .from(ontologyLinks)
    .innerJoin(sources, eq(sources.id, ontologyLinks.sourceEntityId))
    .innerJoin(targets, eq(targets.id, ontologyLinks.targetEntityId))
    .orderBy(ontologyLinks.id),
);

/** For links from before they got one when they were created. */
export const createMissingLinkIndexes = Effect.gen(function* () {
  const links = yield* query((db) =>
    db
      .select({ tableName: ontologyEntities.tableName, columnName: ontologyLinks.columnName })
      .from(ontologyLinks)
      .innerJoin(ontologyEntities, eq(ontologyEntities.id, ontologyLinks.sourceEntityId)),
  );
  for (const { tableName, columnName } of links) {
    yield* query((db) => db.run(sql.raw(buildCreateIndexSql(tableName, columnName))));
  }
});

export const createLink = Effect.fnUntraced(function* (input: CreateLinkInput) {
  if (input.source === input.target) {
    return yield* Effect.fail(new SelfLink());
  }

  const sourceEntity =
    (yield* getEntityByName(input.source)) ??
    (yield* Effect.fail(new EntityNotFound(`Source table "${input.source}" not found`)));
  const targetEntity =
    (yield* getEntityByName(input.target)) ??
    (yield* Effect.fail(new EntityNotFound(`Target table "${input.target}" not found`)));

  const existingLinks = yield* query((db) =>
    db.select().from(ontologyLinks).where(eq(ontologyLinks.sourceEntityId, sourceEntity.id)),
  );
  if (existingLinks.some((link) => link.linkName === input.linkName)) {
    return yield* Effect.fail(new LinkExists(input));
  }

  const columnName = linkColumnName(input.linkName);
  const columns = yield* getEntityColumns(sourceEntity.name);
  if (columns.some((column) => column.name === columnName)) {
    return yield* Effect.fail(new ColumnExists(columnName, input.source));
  }
  if (input.required) {
    yield* refuseRequiredColumn(sourceEntity, columnName);
  }

  const alterTableSql = buildAddForeignKeyColumnSql(
    sourceEntity.tableName,
    columnName,
    targetEntity.tableName,
    input.required,
  );
  const [[created]] = yield* query(async (db) => {
    const saved = await db.batch([
      db
        .insert(ontologyLinks)
        .values({
          sourceEntityId: sourceEntity.id,
          targetEntityId: targetEntity.id,
          linkName: input.linkName,
          columnName,
        })
        .returning(),
      db.run(sql.raw(alterTableSql)),
      db.run(sql.raw(buildCreateIndexSql(sourceEntity.tableName, columnName))),
    ]);
    announce([topics.entities]);
    return saved;
  });
  if (!created) {
    return yield* Effect.die(new Error("The link was not returned after it was created"));
  }

  return {
    id: created.id,
    source: sourceEntity.name,
    target: targetEntity.name,
    linkName: created.linkName,
    columnName: created.columnName,
    createdAt: created.createdAt,
  };
});
