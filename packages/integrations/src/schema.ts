import { sql } from "drizzle-orm";

import { getDb } from "@clanki/db";
import type { RunWithDb } from "@clanki/db/service";

import type { IntegrationContract } from "./contracts/types.ts";
import { AppError } from "@clanki/contracts/errors";
import { createEntity, getEntityByName, markEntityManagedBy } from "@clanki/ontology/entities";
import { createLink, listLinks } from "@clanki/ontology/links";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { buildAddColumnSql } from "@clanki/ontology/ddl";
import { findMissingContractColumns } from "./schema-validation.ts";

async function ensureContractEntity(
  contract: IntegrationContract,
  entity: IntegrationContract["entities"][number],
  runEffect: RunWithDb,
) {
  const existing = await runEffect(getEntityByName(entity.name));

  if (!existing) {
    await runEffect(
      createEntity(
        { name: entity.name, columns: entity.columns },
        { managedBy: contract.type, contractVersion: contract.version },
      ),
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
  const existingColumns = await runEffect(getEntityColumns(entity.name));
  const missingColumns = findMissingContractColumns(existingColumns, entity.columns);

  const [first, ...rest] = missingColumns.map((column) =>
    db.run(sql.raw(buildAddColumnSql(entity.name, column))),
  );
  if (first) {
    await db.batch([first, ...rest]);
  }

  if (!existing.managedBy) {
    await runEffect(markEntityManagedBy(entity.name, contract.type, contract.version));
  }
}

async function ensureContractLink(
  link: IntegrationContract["links"][number],
  runEffect: RunWithDb,
) {
  const links = await runEffect(listLinks());
  const existing = links.find(
    (entry) =>
      entry.source === link.source &&
      entry.target === link.target &&
      entry.linkName === link.linkName,
  );

  if (existing) {
    return;
  }

  await runEffect(
    createLink({
      source: link.source,
      target: link.target,
      linkName: link.linkName,
      required: false,
    }),
  );
}

export async function ensureIntegrationSchema(contract: IntegrationContract, runEffect: RunWithDb) {
  for (const entity of contract.entities) {
    await ensureContractEntity(contract, entity, runEffect);
  }

  for (const link of contract.links) {
    await ensureContractLink(link, runEffect);
  }
}
