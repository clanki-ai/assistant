import { eq, inArray, or, sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { ontologyEntities, ontologyLinks } from "#/db/schema.ts";

import { buildAddForeignKeyColumnSql, linkColumnName } from "./ddl.ts";
import { OntologyError } from "./errors.ts";
import { getEntityByName } from "./entities.ts";
import type { CreateLinkInput } from "./types.ts";

type ResolvedLink = {
  id: number;
  source: string | null;
  target: string | null;
  linkName: string;
  columnName: string;
  createdAt: Date;
};

async function resolveLinks(
  links: Array<{
    id: number;
    sourceEntityId: number;
    targetEntityId: number;
    linkName: string;
    columnName: string;
    createdAt: Date;
  }>,
): Promise<ResolvedLink[]> {
  if (links.length === 0) {
    return [];
  }

  const db = getDb();
  const entityIds = new Set<number>();
  for (const link of links) {
    entityIds.add(link.sourceEntityId);
    entityIds.add(link.targetEntityId);
  }

  const entities = await db
    .select()
    .from(ontologyEntities)
    .where(inArray(ontologyEntities.id, [...entityIds]));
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

export async function listLinks() {
  const db = getDb();
  const links = await db.select().from(ontologyLinks);
  return resolveLinks(links);
}

export async function listLinksForEntity(entityName: string) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    return [];
  }

  const db = getDb();
  const links = await db
    .select()
    .from(ontologyLinks)
    .where(
      or(
        eq(ontologyLinks.sourceEntityId, entity.id),
        eq(ontologyLinks.targetEntityId, entity.id),
      ),
    );

  return resolveLinks(links);
}

export async function listOutgoingLinksForEntity(entityName: string) {
  const entity = await getEntityByName(entityName);
  if (!entity) {
    return [];
  }

  const db = getDb();
  const links = await db
    .select()
    .from(ontologyLinks)
    .where(eq(ontologyLinks.sourceEntityId, entity.id));

  return resolveLinks(links);
}

export async function getLinkCountsByEntity() {
  const db = getDb();
  const [links, entities] = await Promise.all([
    db
      .select({
        sourceEntityId: ontologyLinks.sourceEntityId,
        targetEntityId: ontologyLinks.targetEntityId,
      })
      .from(ontologyLinks),
    db.select({ id: ontologyEntities.id, name: ontologyEntities.name }).from(ontologyEntities),
  ]);

  const entityById = new Map(entities.map((entity) => [entity.id, entity.name]));
  const linkCountByEntity: Record<string, number> = {};

  for (const link of links) {
    const source = entityById.get(link.sourceEntityId);
    const target = entityById.get(link.targetEntityId);
    if (source) {
      linkCountByEntity[source] = (linkCountByEntity[source] ?? 0) + 1;
    }
    if (target) {
      linkCountByEntity[target] = (linkCountByEntity[target] ?? 0) + 1;
    }
  }

  return linkCountByEntity;
}

export async function createLink(input: CreateLinkInput) {
  const db = getDb();

  if (input.source === input.target) {
    throw new OntologyError("Source and target entities must be different", "self_link", 400);
  }

  const sourceEntity = await getEntityByName(input.source);
  if (!sourceEntity) {
    throw new OntologyError(`Source entity "${input.source}" not found`, "entity_not_found", 404);
  }

  const targetEntity = await getEntityByName(input.target);
  if (!targetEntity) {
    throw new OntologyError(`Target entity "${input.target}" not found`, "entity_not_found", 404);
  }

  const columnName = linkColumnName(input.linkName);

  const existingLinksOnSource = await db
    .select()
    .from(ontologyLinks)
    .where(eq(ontologyLinks.sourceEntityId, sourceEntity.id));

  for (const link of existingLinksOnSource) {
    if (link.linkName === input.linkName) {
      throw new OntologyError(
        `Link "${input.linkName}" already exists on "${input.source}"`,
        "link_exists",
        409,
      );
    }

    if (link.columnName === columnName) {
      throw new OntologyError(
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
    throw new OntologyError("Link was created but could not be loaded", "internal_error", 500);
  }

  return created;
}
