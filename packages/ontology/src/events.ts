import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { OntologyEvent } from "@clanki/contracts/ontology/types";
import type { Topic } from "@clanki/contracts/topics";
import type { Database } from "@clanki/db";
import type { Db } from "@clanki/db/service";

type Additions = {
  /** Saved in the same batch as the row. */
  getStatements: (db: Database) => Array<BatchItem<"sqlite">>;
  /** What these statements change. */
  topics: Topic[];
};

/** Runs just before a row is written. It must not write rows itself: those writes wait for this one. */
type RowEventSubscriber = (event: OntologyEvent) => Effect.Effect<Additions, never, Db>;

const subscribers = new Map<string, RowEventSubscriber>();

/** Subscribing again under the same name replaces the earlier subscriber. */
export function subscribeToRowEvents(name: string, subscriber: RowEventSubscriber): void {
  subscribers.set(name, subscriber);
}

export const publishRowEvents = Effect.fnUntraced(function* (events: OntologyEvent[]) {
  const collected: Additions[] = [];
  for (const event of events) {
    for (const subscriber of subscribers.values()) {
      collected.push(yield* subscriber(event));
    }
  }
  return {
    getStatements: (db: Database) => collected.flatMap((additions) => additions.getStatements(db)),
    topics: collected.flatMap(({ topics }) => topics),
  };
});
