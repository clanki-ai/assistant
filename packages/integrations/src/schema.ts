import * as Effect from "effect/Effect";

import { createEntity, findManagedEntity, getEntityByName } from "@clanki/ontology/entities";

import type { IntegrationContract } from "./contracts/types.ts";

const findFreeName = Effect.fnUntraced(function* (wanted: string) {
  let name = wanted;
  for (let count = 2; yield* getEntityByName(name); count += 1) {
    name = `${wanted}_${count}`;
  }
  return name;
});

/** Gives the name of the table that the integration fills. */
export const ensureIntegrationTable = Effect.fnUntraced(function* ({
  type,
  version,
  table,
}: IntegrationContract) {
  const existing = yield* findManagedEntity(type);
  if (existing) {
    return existing.name;
  }
  const name = yield* findFreeName(table.name);
  yield* createEntity({ ...table, name }, { managedBy: type, contractVersion: version });
  return name;
});
