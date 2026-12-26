import { AsyncLocalStorage } from "node:async_hooks";

import type { OntologyEventSource } from "@clanki/contracts/ontology/types";

/** Who or what is writing rows. Ends up in the events of those rows. */
export type RowWriteContext = {
  source: OntologyEventSource;
};

const rowWriteContextStorage = new AsyncLocalStorage<RowWriteContext>();

export function getRowWriteContext(): RowWriteContext {
  return rowWriteContextStorage.getStore() ?? { source: { type: "system" } };
}

export async function withRowWriteContextAsync<T>(
  context: RowWriteContext,
  fn: () => Promise<T>,
): Promise<T> {
  return rowWriteContextStorage.run(context, fn);
}
