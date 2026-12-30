import * as Effect from "effect/Effect";

import type { OntologyEventSource } from "@clanki/contracts/ontology/types";
import type { Db } from "@clanki/db/service";
import { RowSource } from "@clanki/ontology/write-context";

/** An interruption between a row and its hash would write the row again, which starts automations. */
export const writeAs =
  (source: OntologyEventSource) =>
  <A, E>(work: Effect.Effect<A, E, Db>) =>
    Effect.uninterruptible(Effect.provideService(work, RowSource, source));
