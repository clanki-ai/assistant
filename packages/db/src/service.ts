import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { getDb, type Database } from "./index.ts";

/** The database, for code in Effect. */
export class Db extends Context.Service<
  Db,
  {
    /** Nothing can cancel a statement that has started, so interruption waits for it. */
    readonly query: <T>(run: (db: Database) => PromiseLike<T>) => Effect.Effect<T>;
  }
>()("@clanki/db/Db") {
  /** Takes the open database for every query, as long as `initDatabase()` is what opens it. */
  static readonly layer = Layer.succeed(this, {
    query: (run) => Effect.uninterruptible(Effect.promise(async () => run(getDb()))),
  });
}

/** Runs one query or `db.batch()`. That it fails is unexpected, so it is not in the type. */
export function query<T>(run: (db: Database) => PromiseLike<T>): Effect.Effect<T, never, Db> {
  return Db.use((db) => db.query(run));
}

/** Runs an effect that needs only the database. The server gives it to code in packages that uses promises. */
export type RunWithDb = <A, E>(effect: Effect.Effect<A, E, Db>) => Promise<A>;
