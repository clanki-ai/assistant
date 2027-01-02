import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as WorkflowEngine from "effect/workflow/WorkflowEngine";

import type { ReportError } from "@clanki/contracts/errors";

import { isInterrupted } from "../causes.ts";

/** What we keep of a run ourselves, in the database of the engine. */
export class Runs extends Context.Service<
  Runs,
  {
    readonly report: (error: Error, context: Record<string, unknown>) => Effect.Effect<void>;
    /**
     * Runs one step once it is its turn, and tells it how often it has begun, this time included. The
     * engine itself does not know: work that kills the process would begin again forever. A normal stop
     * does not count.
     */
    readonly begin: <A, E, R>(
      step: string,
      queue: string | null,
      work: (begun: number) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E, Exclude<R, Scope.Scope> | WorkflowEngine.WorkflowInstance>;
    readonly markEnded: (run: string, workflow: string) => Effect.Effect<void>;
    readonly listEnded: Effect.Effect<Array<{ run: string; workflow: string }>>;
    readonly forget: (run: string) => Effect.Effect<void>;
  }
>()("@clanki/engine/workflows/Runs") {
  static readonly layer = (options: RunsOptions) => Layer.effect(this, makeRuns(options));
}

type RunsOptions = {
  onError: ReportError;
  takeTurn: (queue: string | null) => Effect.Effect<void, never, Scope.Scope>;
};

const makeRuns = Effect.fnUntraced(function* ({ onError, takeTurn }: RunsOptions) {
  const sql = yield* SqlClient.SqlClient;
  yield* Effect.orDie(sql`
    CREATE TABLE IF NOT EXISTS clanki_begun_steps (
      run TEXT NOT NULL, step TEXT NOT NULL, times INTEGER NOT NULL, PRIMARY KEY (run, step)
    )`);
  yield* Effect.orDie(sql`
    CREATE TABLE IF NOT EXISTS clanki_ended_runs (run TEXT PRIMARY KEY, workflow TEXT NOT NULL)`);

  const count = (run: string, step: string) =>
    sql<{ times: number }>`
      INSERT INTO clanki_begun_steps (run, step, times) VALUES (${run}, ${step}, 1)
      ON CONFLICT DO UPDATE SET times = times + 1 RETURNING times`.pipe(
      Effect.map(([row]) => row?.times ?? 1),
      Effect.orDie,
    );
  const uncount = (run: string, step: string) =>
    Effect.orDie(
      sql`UPDATE clanki_begun_steps SET times = times - 1 WHERE run = ${run} AND step = ${step}`,
    );

  return Runs.of({
    report: (error, context) => Effect.sync(() => onError(error, context)),

    begin: (step, queue, work) =>
      Effect.gen(function* () {
        const { executionId } = yield* WorkflowEngine.WorkflowInstance;
        yield* takeTurn(queue);
        return yield* Effect.uninterruptibleMask(
          Effect.fnUntraced(function* (restore) {
            const begun = yield* count(executionId, step);
            const exit = yield* Effect.exit(restore(work(begun)));
            if (Exit.isFailure(exit) && (yield* isInterrupted)) {
              yield* uncount(executionId, step);
            }
            return yield* exit;
          }),
        );
      }).pipe(Effect.scoped),

    markEnded: (run, workflow) =>
      sql`INSERT INTO clanki_ended_runs ${sql.insert({ run, workflow })} ON CONFLICT DO NOTHING`.pipe(
        Effect.orDie,
        Effect.asVoid,
      ),
    listEnded: sql<{
      run: string;
      workflow: string;
    }>`SELECT run, workflow FROM clanki_ended_runs`.pipe(
      Effect.map((rows) => [...rows]),
      Effect.orDie,
    ),
    forget: Effect.fnUntraced(function* (run) {
      yield* Effect.orDie(sql`DELETE FROM clanki_begun_steps WHERE run = ${run}`);
      yield* Effect.orDie(sql`DELETE FROM clanki_ended_runs WHERE run = ${run}`);
    }),
  });
});
