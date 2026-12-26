import type { BatchItem } from "drizzle-orm/batch";

import type { RowRecord } from "./row-validation.ts";
import type {
  ExternalKey,
  OntologyEvent,
  OntologyEventType,
} from "@clanki/contracts/ontology/types";
import { getRowWriteContext } from "./write-context.ts";

/**
 * Called just before a row is written. The statements it returns are stored in the
 * same batch as the row, so either both are saved or neither is. If it throws, the row
 * is not written. It must not write rows itself: those writes wait for this one.
 */
export type RowEventSubscriber = (event: OntologyEvent) => Promise<Array<BatchItem<"sqlite">>>;

const subscribers = new Map<string, RowEventSubscriber>();

/** Subscribing again under the same name replaces the earlier subscriber. */
export function subscribeToRowEvents(name: string, subscriber: RowEventSubscriber): void {
  subscribers.set(name, subscriber);
}

export function createRowEvent(
  type: OntologyEventType,
  entity: string,
  row: RowRecord & { id: number },
  external?: ExternalKey,
): OntologyEvent {
  return {
    id: crypto.randomUUID(),
    type,
    entity,
    rowId: row.id,
    row,
    ...(external ? { external } : {}),
    source: getRowWriteContext().source,
    occurredAt: new Date().toISOString(),
  };
}

/** Collects what the subscribers want to store together with the rows of these events. */
export async function publishRowEvents(
  events: OntologyEvent[],
): Promise<Array<BatchItem<"sqlite">>> {
  const statements: Array<BatchItem<"sqlite">> = [];
  for (const event of events) {
    for (const subscriber of subscribers.values()) {
      statements.push(...(await subscriber(event)));
    }
  }
  return statements;
}
