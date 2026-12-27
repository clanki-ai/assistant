import * as Context from "effect/Context";

import type { OntologyEventSource } from "@clanki/contracts/ontology/types";

export const RowSource = Context.Reference<OntologyEventSource>("@clanki/ontology/RowSource", {
  defaultValue: () => ({ type: "system" }),
});
