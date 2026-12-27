import * as Effect from "effect/Effect";

import { addColumns, createEntity, getEntityByName } from "@clanki/ontology/entities";
import { getEntityColumns } from "@clanki/ontology/introspect";
import { createLink, listLinks } from "@clanki/ontology/links";

import type { IntegrationContract } from "./contracts/types.ts";

const ensureContractEntity = Effect.fnUntraced(function* (
  contract: IntegrationContract,
  entity: IntegrationContract["entities"][number],
) {
  if (!(yield* getEntityByName(entity.name))) {
    yield* createEntity(
      { name: entity.name, columns: entity.columns },
      { managedBy: contract.type, contractVersion: contract.version },
    );
    return;
  }

  const existing = new Set((yield* getEntityColumns(entity.name)).map(({ name }) => name));
  yield* addColumns(
    entity.name,
    entity.columns.filter(({ name }) => !existing.has(name)),
  );
});

const ensureContractLink = Effect.fnUntraced(function* (
  link: IntegrationContract["links"][number],
) {
  const links = yield* listLinks();
  const exists = links.some(
    (entry) =>
      entry.source === link.source &&
      entry.target === link.target &&
      entry.linkName === link.linkName,
  );
  if (!exists) {
    yield* createLink({ ...link, required: false });
  }
});

export const ensureIntegrationSchema = Effect.fnUntraced(function* (contract: IntegrationContract) {
  for (const entity of contract.entities) {
    yield* ensureContractEntity(contract, entity);
  }

  for (const link of contract.links) {
    yield* ensureContractLink(link);
  }
});
