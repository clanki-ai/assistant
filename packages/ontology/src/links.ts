import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import { linkColumnName, type CreateLinkInput } from "@clanki/contracts/ontology/types";
import { ontologyEntities, ontologyLinks } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { buildAddForeignKeyColumnSql } from "./ddl.ts";
import {
  ColumnExists,
  EntityNotFound,
  getEntityByName,
  refuseRequiredColumnWithRows,
} from "./entities.ts";
import { getEntityColumns } from "./introspect.ts";

class SelfLink extends AppError {
  readonly _tag = "SelfLink";

  constructor() {
    super("Source and target entities must be different", "self_link", 400);
  }
}

class LinkExists extends AppError {
  readonly _tag = "LinkExists";

  constructor({ linkName, source }: CreateLinkInput) {
    super(`Link "${linkName}" already exists on "${source}"`, "link_exists", 409);
  }
}

export type OutboundForeignKey = {
  columnName: string;
  targetEntity: string;
};

export function outboundForeignKeys(
  entityName: string,
  links: Effect.Success<ReturnType<typeof listLinks>>,
): OutboundForeignKey[] {
  return links.flatMap((link) =>
    link.source === entityName && link.target
      ? [{ columnName: link.columnName, targetEntity: link.target }]
      : [],
  );
}

export const listLinks = Effect.fnUntraced(function* () {
  const [links, entities] = yield* query((db) =>
    db.batch([db.select().from(ontologyLinks), db.select().from(ontologyEntities)]),
  );
  const entityById = new Map(entities.map((entity) => [entity.id, entity.name]));

  return links.map((link) => ({
    id: link.id,
    source: entityById.get(link.sourceEntityId) ?? null,
    target: entityById.get(link.targetEntityId) ?? null,
    linkName: link.linkName,
    columnName: link.columnName,
    createdAt: link.createdAt,
  }));
});

export const createLink = Effect.fnUntraced(function* (input: CreateLinkInput) {
  if (input.source === input.target) {
    return yield* Effect.fail(new SelfLink());
  }

  const sourceEntity =
    (yield* getEntityByName(input.source)) ??
    (yield* Effect.fail(new EntityNotFound(`Source entity "${input.source}" not found`)));
  const targetEntity =
    (yield* getEntityByName(input.target)) ??
    (yield* Effect.fail(new EntityNotFound(`Target entity "${input.target}" not found`)));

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
    yield* refuseRequiredColumnWithRows(sourceEntity.name, columnName);
  }

  const alterTableSql = buildAddForeignKeyColumnSql(
    sourceEntity.name,
    columnName,
    targetEntity.name,
    input.required,
  );
  const [[created]] = yield* query((db) =>
    db.batch([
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
    ]),
  );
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
