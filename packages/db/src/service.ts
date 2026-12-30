import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { Database } from "./client.ts";
import { getDb } from "./connection.ts";

export type { Database } from "./client.ts";

export type Db = { readonly _: unique symbol };

export const Db = Context.Service<
  Db,
  {
    /** Nothing can cancel a statement that has started, so interruption waits for it. */
    readonly query: <T>(run: (db: Database) => PromiseLike<T>) => Effect.Effect<T>;
  }
>("@clanki/db/Db");

export const dbLayer = Layer.succeed(Db, {
  query: (run) => Effect.uninterruptible(Effect.promise(async () => run(getDb()))),
});

export function query<T>(run: (db: Database) => PromiseLike<T>): Effect.Effect<T, never, Db> {
  return Db.use((db) => db.query(run));
}
