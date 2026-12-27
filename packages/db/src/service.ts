import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { getDb, type Database } from "./index.ts";

export class Db extends Context.Service<
  Db,
  {
    /** Nothing can cancel a statement that has started, so interruption waits for it. */
    readonly query: <T>(run: (db: Database) => PromiseLike<T>) => Effect.Effect<T>;
  }
>()("@clanki/db/Db") {
  static readonly layer = Layer.succeed(this, {
    query: (run) => Effect.uninterruptible(Effect.promise(async () => run(getDb()))),
  });
}

export function query<T>(run: (db: Database) => PromiseLike<T>): Effect.Effect<T, never, Db> {
  return Db.use((db) => db.query(run));
}
