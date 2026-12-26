import { eq, sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { ontologyEntities, ontologyLinks } from "#/db/schema.ts";

import { buildAddForeignKeyColumnSql } from "./ddl.ts";
import { AppError } from "@clanki/contracts/errors";
import { getEntityByName } from "./entities.ts";
import { linkColumnName, type CreateLinkInput } from "@clanki/contracts/ontology/types";

export type OutboundForeignKey = {
  columnName: string;
  targetEntity: string;
};

export function outboundForeignKeys(
  entityName: string,
  links: Awaited<ReturnType<typeof listLinks>>,
): OutboundForeignKey[] {
  return links.flatMap((link) =>
    link.source === entityName && link.target
      ? [{ columnName: link.columnName, targetEntity: link.target }]
      : [],
  );
}

export async function listLinks() {
  const db = getDb();

  const links = await db.select().from(ontologyLinks);

  const entities = await db.select().from(ontologyEntities);
  const entityById = new Map(entities.map((entity) => [entity.id, entity.name]));

  return links.map((link) => ({
    id: link.id,
    source: entityById.get(link.sourceEntityId) ?? null,
    target: entityById.get(link.targetEntityId) ?? null,
    linkName: link.linkName,
    columnName: link.columnName,
    createdAt: link.createdAt,
  }));
}

export async function createLink(input: CreateLinkInput) {
  const db = getDb();

  if (input.source === input.target) {
    throw new AppError("Source and target entities must be different", "self_link", 400);
  }

  const sourceEntity = await getEntityByName(input.source);
  if (!sourceEntity) {
    throw new AppError(`Source entity "${input.source}" not found`, "entity_not_found", 404);
  }

  const targetEntity = await getEntityByName(input.target);
  if (!targetEntity) {
    throw new AppError(`Target entity "${input.target}" not found`, "entity_not_found", 404);
  }

  const columnName = linkColumnName(input.linkName);

  const existingLinksOnSource = await db
    .select()
    .from(ontologyLinks)
    .where(eq(ontologyLinks.sourceEntityId, sourceEntity.id));

  for (const link of existingLinksOnSource) {
    if (link.linkName === input.linkName) {
      throw new AppError(
        `Link "${input.linkName}" already exists on "${input.source}"`,
        "link_exists",
        409,
      );
    }

    if (link.columnName === columnName) {
      throw new AppError(
        `Column "${columnName}" already exists on "${input.source}"`,
        "column_exists",
        409,
      );
    }
  }

  const alterTableSql = buildAddForeignKeyColumnSql(
    sourceEntity.name,
    columnName,
    targetEntity.name,
    input.required,
  );

  await db.batch([
    db.insert(ontologyLinks).values({
      sourceEntityId: sourceEntity.id,
      targetEntityId: targetEntity.id,
      linkName: input.linkName,
      columnName,
    }),
    db.run(sql.raw(alterTableSql)),
  ]);

  const links = await listLinks();
  const created = links.find(
    (link) =>
      link.source === input.source &&
      link.target === input.target &&
      link.linkName === input.linkName,
  );

  if (!created) {
    throw new AppError("Link was created but could not be loaded", "internal_error", 500);
  }

  return created;
}
