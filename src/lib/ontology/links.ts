import { eq } from 'drizzle-orm'
import { sql } from 'drizzle-orm'

import { getDb } from '#/db/index.ts'
import { ontologyEntities, ontologyLinks } from '#/db/schema.ts'

import { buildAddForeignKeyColumnSql, linkColumnName } from './ddl.ts'
import { OntologyError } from './errors.ts'
import { getEntityByName } from './entities.ts'
import type { CreateLinkInput } from './types.ts'

export async function listLinks() {
  const db = getDb()

  const links = await db.select().from(ontologyLinks)

  const entities = await db.select().from(ontologyEntities)
  const entityById = new Map(entities.map((entity) => [entity.id, entity.name]))

  return links.map((link) => ({
    id: link.id,
    source: entityById.get(link.sourceEntityId) ?? null,
    target: entityById.get(link.targetEntityId) ?? null,
    linkName: link.linkName,
    columnName: link.columnName,
    createdAt: link.createdAt,
  }))
}

export async function createLink(input: CreateLinkInput) {
  const db = getDb()

  if (input.source === input.target) {
    throw new OntologyError(
      'Source and target entities must be different',
      'self_link',
      400,
    )
  }

  const sourceEntity = await getEntityByName(input.source)
  if (!sourceEntity) {
    throw new OntologyError(
      `Source entity "${input.source}" not found`,
      'entity_not_found',
      404,
    )
  }

  const targetEntity = await getEntityByName(input.target)
  if (!targetEntity) {
    throw new OntologyError(
      `Target entity "${input.target}" not found`,
      'entity_not_found',
      404,
    )
  }

  const columnName = linkColumnName(input.linkName)

  const existingLinksOnSource = await db
    .select()
    .from(ontologyLinks)
    .where(eq(ontologyLinks.sourceEntityId, sourceEntity.id))

  for (const link of existingLinksOnSource) {
    if (link.linkName === input.linkName) {
      throw new OntologyError(
        `Link "${input.linkName}" already exists on "${input.source}"`,
        'link_exists',
        409,
      )
    }

    if (link.columnName === columnName) {
      throw new OntologyError(
        `Column "${columnName}" already exists on "${input.source}"`,
        'column_exists',
        409,
      )
    }
  }

  const alterTableSql = buildAddForeignKeyColumnSql(
    sourceEntity.name,
    columnName,
    targetEntity.name,
    input.required,
  )

  await db.batch([
    db.insert(ontologyLinks).values({
      sourceEntityId: sourceEntity.id,
      targetEntityId: targetEntity.id,
      linkName: input.linkName,
      columnName,
    }),
    db.run(sql.raw(alterTableSql)),
  ])

  const links = await listLinks()
  const created = links.find(
    (link) =>
      link.source === input.source &&
      link.target === input.target &&
      link.linkName === input.linkName,
  )

  if (!created) {
    throw new OntologyError(
      'Link was created but could not be loaded',
      'internal_error',
      500,
    )
  }

  return created
}
