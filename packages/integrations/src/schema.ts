import * as Effect from "effect/Effect";

import {
  createEntity,
  findManagedEntity,
  getEntityByName,
  updateManagedEntity,
} from "@clanki/ontology/entities";

import { gmailContract } from "./contracts/gmail.ts";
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
  indexes,
}: IntegrationContract) {
  const existing = yield* findManagedEntity(type);
  if (existing) {
    return existing.name;
  }
  const name = yield* findFreeName(table.name);
  yield* createEntity({ ...table, name }, { managedBy: type, contractVersion: version, indexes });
  return name;
});

/** For tables that an older version of Clanki created. */
export const updateIntegrationTables = Effect.gen(function* () {
  const { type, version, table, indexes } = gmailContract;
  const existing = yield* findManagedEntity(type);
  if (existing && existing.contractVersion !== version) {
    yield* updateManagedEntity(existing, table, { contractVersion: version, indexes });
  }
});
