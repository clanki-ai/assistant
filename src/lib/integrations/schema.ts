import { sql } from "drizzle-orm";

import { getDb } from "#/db/index.ts";

import type { IntegrationContract } from "./contracts/types.ts";
import { AppError } from "#/lib/errors.ts";
import {
  createEntity,
  getEntityByName,
  markEntityManagedBy,
  setEntityMetadata,
} from "#/lib/ontology/entities.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { getEntityColumns } from "#/lib/ontology/introspect.ts";
import { buildAddColumnSql } from "#/lib/ontology/ddl.ts";
import type { ColumnDescription } from "#/lib/ontology/types.ts";
import { findMissingContractColumns } from "./schema-validation.ts";

function contractColumnDescriptions(
  entity: IntegrationContract["entities"][number],
): ColumnDescription[] {
  return entity.columns
    .filter((column) => column.description !== undefined)
    .map((column) => ({ name: column.name, description: column.description ?? null }));
}

async function ensureContractEntity(
  contract: IntegrationContract,
  entity: IntegrationContract["entities"][number],
) {
  const existing = await getEntityByName(entity.name);

  if (!existing) {
    await createEntity(
      { name: entity.name, description: entity.description, columns: entity.columns },
      { managedBy: contract.type, contractVersion: contract.version },
    );
    return;
  }

  if (existing.managedBy && existing.managedBy !== contract.type) {
    throw new AppError(
      `Entity "${entity.name}" is managed by integration "${existing.managedBy}"`,
      "schema_conflict",
      409,
    );
  }

  const db = getDb();
  const existingColumns = await getEntityColumns(db, entity.name);
  const missingColumns = findMissingContractColumns(existingColumns, entity.columns);

  if (missingColumns.length > 0) {
    const statements = missingColumns.map((column) =>
      db.run(sql.raw(buildAddColumnSql(entity.name, column))),
    );
    const [first, ...rest] = statements;
    await db.batch([first, ...rest]);
  }

  await setEntityMetadata(entity.name, {
    description: entity.description ?? null,
    columns: contractColumnDescriptions(entity),
  });

  if (!existing.managedBy) {
    await markEntityManagedBy(entity.name, contract.type, contract.version);
  }
}

async function ensureContractLink(link: IntegrationContract["links"][number]) {
  const links = await listLinks();
  const existing = links.find(
    (entry) =>
      entry.source === link.source &&
      entry.target === link.target &&
      entry.linkName === link.linkName,
  );

  if (existing) {
    return;
  }

  await createLink({
    source: link.source,
    target: link.target,
    linkName: link.linkName,
    required: link.required ?? false,
  });
}

export async function ensureIntegrationSchema(contract: IntegrationContract) {
  for (const entity of contract.entities) {
    await ensureContractEntity(contract, entity);
  }

  for (const link of contract.links) {
    await ensureContractLink(link);
  }
}
