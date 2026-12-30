/* oxlint-disable clanki/rows-only-writes, effecttsgo/missing-return-yield-star, effecttsgo/unstable-api-usage, no-console -- throwaway experiment, never merged */
/** Throwaway: the workflows of the experiments. */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Activity from "effect/workflow/Activity";
import * as DurableClock from "effect/workflow/DurableClock";
import * as DurableDeferred from "effect/workflow/DurableDeferred";
import * as Workflow from "effect/workflow/Workflow";

export const emit = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ at: Date.now(), event, ...data }));

export type Variant = "renamed" | "wider-result" | "other-result" | undefined;

export const Approval = DurableDeferred.make("approval", { success: Schema.String });

/** first → slow → sleep → approval → last. A length of 0 skips the step. */
export const Demo = Workflow.make("Demo", {
  payload: {
    id: Schema.String,
    slowMs: Schema.Number,
    sleepMs: Schema.Number,
    inMemory: Schema.Boolean,
    approval: Schema.Boolean,
  },
  idempotencyKey: ({ id }) => id,
  success: Schema.String,
});

const step = <A, I>(id: string, name: string, success: Schema.Codec<A, I>, run: Effect.Effect<A>) =>
  Activity.make({
    name,
    success,
    execute: Effect.gen(function* () {
      emit("activity started", { id, name });
      const result = yield* run;
      emit("activity ended", { id, name });
      return result;
    }).pipe(
      Effect.onInterrupt(() => Effect.sync(() => emit("activity interrupted", { id, name }))),
    ),
  });

export const demoLayer = (variant: Variant, suspendOnFailure = false) =>
  Demo.annotate(Workflow.SuspendOnFailure, suspendOnFailure).toLayer(
    Effect.fnUntraced(
      function* ({ id, slowMs, sleepMs, inMemory, approval }) {
        emit("workflow body", { id });
        const name = variant === "renamed" ? "first-renamed" : "first";
        const first = yield* variant === "wider-result"
          ? step(
              id,
              name,
              Schema.Struct({ value: Schema.Number, note: Schema.optional(Schema.String) }),
              Effect.succeed({ value: 2, note: "new" }),
            )
          : variant === "other-result"
            ? step(
                id,
                name,
                Schema.Struct({ value: Schema.Number, added: Schema.String }),
                Effect.succeed({ value: 2, added: "new" }),
              )
            : step(id, name, Schema.Struct({ value: Schema.Number }), Effect.succeed({ value: 1 }));
        if (slowMs > 0) {
          yield* step(id, "slow", Schema.Void, Effect.sleep(slowMs));
        }
        if (sleepMs > 0) {
          emit("sleeping", { id, due: Date.now() + sleepMs });
          yield* DurableClock.sleep({
            name: "pause",
            duration: sleepMs,
            ...(inMemory ? {} : { inMemoryThreshold: 0 }),
          });
          emit("awake", { id });
        }
        const answer = approval ? yield* DurableDeferred.await(Approval) : "none";
        yield* step(id, "last", Schema.Void, Effect.void);
        return `${JSON.stringify(first)} ${answer}`;
      },
      (effect, { id }) =>
        effect.pipe(
          Effect.tapCause((cause) =>
            Effect.sync(() => emit("workflow cause", { id, cause: String(cause).slice(0, 300) })),
          ),
          Effect.tap((result) => Effect.sync(() => emit("workflow ended", { id, result }))),
        ),
    ),
  );

/** An activity that always kills the process, with or without a count of our own. */
export const Killer = Workflow.make("Killer", {
  payload: { id: Schema.String, guarded: Schema.Boolean },
  idempotencyKey: ({ id }) => id,
  error: Schema.String,
});

export const killerLayer = Killer.toLayer(
  Effect.fnUntraced(
    function* ({ id, guarded }) {
      const sql = yield* SqlClient.SqlClient;
      const dieNow = Effect.sync(() => process.kill(process.pid, "SIGKILL")).pipe(
        Effect.andThen(Effect.never),
      );
      yield* Activity.make({
        name: "kill",
        error: Schema.String,
        execute: Effect.gen(function* () {
          // Outside of the result of the activity, because that is saved only when it ends.
          const [row] = yield* sql<{ starts: number }>`
          INSERT INTO spike_starts (id, starts) VALUES (${id}, 1)
          ON CONFLICT (id) DO UPDATE SET starts = starts + 1 RETURNING starts`.pipe(Effect.orDie);
          emit("kill started", {
            id,
            starts: row?.starts,
            attempt: yield* Activity.CurrentAttempt,
          });
          if (guarded && (row?.starts ?? 0) > 6) {
            return yield* Effect.fail("It stopped the process 6 times");
          }
          yield* dieNow;
        }),
      });
    },
    (effect, { id }) =>
      Effect.tapCause(effect, (cause) =>
        Effect.sync(() => emit("workflow cause", { id, cause: String(cause).slice(0, 200) })),
      ),
  ),
).pipe(
  Layer.provide(
    Layer.effectDiscard(
      Effect.flatMap(
        SqlClient.SqlClient,
        (sql) => sql`CREATE TABLE IF NOT EXISTS spike_starts (id TEXT PRIMARY KEY, starts INTEGER)`,
      ).pipe(Effect.orDie),
    ),
  ),
);

/** For stopping: `ends` says how the activity takes an interruption. */
export const Stubborn = Workflow.make("Stubborn", {
  payload: {
    id: Schema.String,
    ends: Schema.Literals(["at once", "after 3 s", "never"]),
    ms: Schema.Number,
  },
  idempotencyKey: ({ id }) => id,
});

export const stubbornLayer = Stubborn.toLayer(
  Effect.fnUntraced(function* ({ id, ends, ms }) {
    yield* step(id, "before", Schema.Void, Effect.void);
    const work = Effect.sleep(ms);
    yield* step(
      id,
      "stubborn",
      Schema.Void,
      ends === "at once"
        ? work
        : ends === "after 3 s"
          ? Effect.onInterrupt(work, () => Effect.sleep("3 seconds"))
          : Effect.uninterruptible(work),
    );
    emit("workflow ended", { id });
  }),
);
