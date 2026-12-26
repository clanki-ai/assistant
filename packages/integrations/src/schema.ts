import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { query } from "@clanki/db/service";
import { buildAddColumnSql } from "@clanki/ontology/ddl";
import { createEntity, getEntityByName, markEntityManagedBy } from "@clanki/ontology/entities";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { createLink, listLinks } from "@clanki/ontology/links";

import type { IntegrationContract } from "./contracts/types.ts";
import { findMissingContractColumns, SchemaConflict } from "./schema-validation.ts";

const ensureContractEntity = Effect.fnUntraced(function* (
  contract: IntegrationContract,
  entity: IntegrationContract["entities"][number],
) {
  const existing = yield* getEntityByName(entity.name);

  if (!existing) {
    yield* createEntity(
      { name: entity.name, columns: entity.columns },
      { managedBy: contract.type, contractVersion: contract.version },
    );
    return;
  }

  if (existing.managedBy && existing.managedBy !== contract.type) {
    return yield* Effect.fail(
      new SchemaConflict(
        `Entity "${entity.name}" is managed by integration "${existing.managedBy}"`,
      ),
    );
  }

  const existingColumns = yield* getEntityColumns(entity.name);
  const missingColumns = yield* findMissingContractColumns(existingColumns, entity.columns);
  yield* query(async (db) => {
    const [first, ...rest] = missingColumns.map((column) =>
      db.run(sql.raw(buildAddColumnSql(entity.name, column))),
    );
    if (first) {
      await db.batch([first, ...rest]);
    }
  });

  if (!existing.managedBy) {
    yield* markEntityManagedBy(entity.name, contract.type, contract.version);
  }
});

const ensureContractLink = Effect.fnUntraced(function* (
  link: IntegrationContract["links"][number],
) {
  const links = yield* listLinks();
  const existing = links.find(
    (entry) =>
      entry.source === link.source &&
      entry.target === link.target &&
      entry.linkName === link.linkName,
  );

  if (existing) {
    return;
  }

  yield* createLink({
    source: link.source,
    target: link.target,
    linkName: link.linkName,
    required: false,
  });
});

export const ensureIntegrationSchema = Effect.fnUntraced(function* (contract: IntegrationContract) {
  for (const entity of contract.entities) {
    yield* ensureContractEntity(contract, entity);
  }

  for (const link of contract.links) {
    yield* ensureContractLink(link);
  }
});
