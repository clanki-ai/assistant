import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { OntologyEvent } from "@clanki/contracts/ontology/types";
import type { Database } from "@clanki/db";
import type { Db } from "@clanki/db/service";

/** Builds statements for a batch that somebody else runs. */
type Statements = (db: Database) => Array<BatchItem<"sqlite">>;

/**
 * Runs just before a row is written. The statements it returns are stored in the same batch as the
 * row, so either both are saved or neither is. When it dies, the row is not written. It must not
 * write rows itself: those writes wait for this one.
 */
type RowEventSubscriber = (event: OntologyEvent) => Effect.Effect<Statements, never, Db>;

const subscribers = new Map<string, RowEventSubscriber>();

/** Subscribing again under the same name replaces the earlier subscriber. */
export function subscribeToRowEvents(name: string, subscriber: RowEventSubscriber): void {
  subscribers.set(name, subscriber);
}

/** Collects what the subscribers want to store together with the rows of these events. */
export const publishRowEvents = Effect.fnUntraced(function* (events: OntologyEvent[]) {
  const collected: Statements[] = [];
  for (const event of events) {
    for (const subscriber of subscribers.values()) {
      collected.push(yield* subscriber(event));
    }
  }
  return (db: Database) => collected.flatMap((build) => build(db));
});
