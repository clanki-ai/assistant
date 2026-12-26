import * as Context from "effect/Context";

import type { OntologyEventSource } from "@clanki/contracts/ontology/types";

/**
 * Who or what is writing rows. Ends up in the events of those rows. Set it with
 * `Effect.provideService(RowSource, { … })`.
 */
export const RowSource = Context.Reference<OntologyEventSource>("@clanki/ontology/RowSource", {
  defaultValue: () => ({ type: "system" }),
});
