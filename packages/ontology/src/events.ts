import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { OntologyEvent } from "@clanki/contracts/ontology/types";
import type { Database } from "@clanki/db";
import type { Db } from "@clanki/db/service";

type Statements = (db: Database) => Array<BatchItem<"sqlite">>;

/**
 * Runs just before a row is written, and its statements are saved in the same batch. It must not write
 * rows itself: those writes wait for this one.
 */
type RowEventSubscriber = (event: OntologyEvent) => Effect.Effect<Statements, never, Db>;

const subscribers = new Map<string, RowEventSubscriber>();

/** Subscribing again under the same name replaces the earlier subscriber. */
export function subscribeToRowEvents(name: string, subscriber: RowEventSubscriber): void {
  subscribers.set(name, subscriber);
}

export const publishRowEvents = Effect.fnUntraced(function* (events: OntologyEvent[]) {
  const collected: Statements[] = [];
  for (const event of events) {
    for (const subscriber of subscribers.values()) {
      collected.push(yield* subscriber(event));
    }
  }
  return (db: Database) => collected.flatMap((build) => build(db));
});
