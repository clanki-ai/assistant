/* oxlint-disable curly, effecttsgo/unsafe-effect-type-assertion, effecttsgo/unstable-api-usage, no-restricted-properties, no-underscore-dangle, typescript/dot-notation, typescript/no-confusing-void-expression, typescript/no-unnecessary-condition, typescript/no-unsafe-type-assertion -- throwaway experiment, never merged */
/** Throwaway: one process with the engine. SIGTERM closes its layers, SIGKILL is the crash. */
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import * as MessageStorage from "effect/cluster/MessageStorage";
import * as Sharding from "effect/cluster/Sharding";
import * as EntityAddress from "effect/cluster/EntityAddress";
import * as EntityId from "effect/cluster/EntityId";
import * as EntityType from "effect/cluster/EntityType";
import * as DurableDeferred from "effect/workflow/DurableDeferred";

import { CHOSEN, engineLayer, statements, type EngineSettings } from "./engine.ts";
import {
  Approval,
  Demo,
  demoLayer,
  emit,
  Killer,
  killerLayer,
  Stubborn,
  stubbornLayer,
  type Variant,
} from "./workflows.ts";

type DemoOptions = Partial<Omit<typeof Demo.payloadSchema.Type, "id">>;
export type Action =
  | { do: "demo"; id: string; options?: DemoOptions }
  | { do: "kill"; id: string; guarded: boolean }
  | { do: "stubborn"; id: string; ends: "at once" | "after 3 s" | "never"; ms: number }
  | { do: "approve"; id: string }
  | { do: "poll"; id: string }
  | { do: "wait"; ms: number }
  | { do: "count"; ms: number }
  | { do: "rows" }
  /** Many runs at once: how many steps run together, how long it takes and what it stores. */
  | { do: "many"; runs: number }
  | { do: "resume"; id: string }
  /** What `MessageRetention` does, for everything that was completed up to now. */
  | { do: "delete processed" }
  /** Everything of one run. */
  | { do: "clear run"; id: string }
  | { do: "sql"; query: string };

export type WorkerOptions = {
  file: string;
  settings?: "default" | "chosen" | EngineSettings | undefined;
  variant?: Variant;
  /** Leaves the workflow out, as after removing or renaming one. */
  withoutDemo?: boolean;
  busyTimeout?: number;
  /** Keeps a failed run, so that it can go on after a fix. */
  suspendOnFailure?: boolean;
  actions?: Action[];
};

const demoPayload = (id: string, options: DemoOptions = {}) => ({
  id,
  slowMs: 0,
  sleepMs: 0,
  inMemory: false,
  approval: false,
  ...options,
});

const executionId = (id: string) => Demo.executionId(demoPayload(id));

const act = Effect.fnUntraced(function* (action: Action) {
  const sql = yield* SqlClient.SqlClient;
  switch (action.do) {
    case "demo": {
      const run = yield* Demo.execute(demoPayload(action.id, action.options), { discard: true });
      return emit("executed", { id: action.id, run });
    }
    case "kill":
      yield* Killer.execute({ id: action.id, guarded: action.guarded }, { discard: true });
      return;
    case "stubborn":
      yield* Stubborn.execute(
        { id: action.id, ends: action.ends, ms: action.ms },
        { discard: true },
      );
      return;
    case "approve": {
      const token = DurableDeferred.tokenFromExecutionId(Approval, {
        workflow: Demo,
        executionId: yield* executionId(action.id),
      });
      yield* DurableDeferred.succeed(Approval, { token, value: "yes" });
      return emit("approved", { id: action.id });
    }
    case "poll": {
      const result = yield* Demo.poll(yield* executionId(action.id));
      return emit("polled", {
        id: action.id,
        result: Option.match(result, {
          onNone: () => "nothing",
          onSome: (value) =>
            value._tag === "Suspended"
              ? "suspended"
              : Exit.match(value.exit, {
                  onSuccess: (success) => `success ${success}`,
                  onFailure: (cause) => `failure ${String(cause).slice(0, 400)}`,
                }),
        }),
      });
    }
    case "wait":
      yield* Effect.sleep(action.ms);
      return;
    case "count": {
      const before = { ...statements, bySql: new Map(statements.bySql) };
      const cpu = process.cpuUsage();
      yield* Effect.sleep(action.ms);
      const used = process.cpuUsage(cpu);
      const perMinute = (value: number) => Math.round((value * 60_000) / action.ms);
      emit("statements per minute", {
        reads: perMinute(statements.reads - before.reads),
        writes: perMinute(statements.writes - before.writes),
        transactions: perMinute(statements.transactions - before.transactions),
        cpuMs: perMinute((used.user + used.system) / 1000),
      });
      for (const [query, count] of statements.bySql) {
        const more = count - (before.bySql.get(query) ?? 0);
        if (more > 0) emit("  statement", { perMinute: perMinute(more), query });
      }
      return;
    }
    case "many": {
      const from = Date.now();
      const before = statements.reads + statements.writes;
      const ids = Array.from({ length: action.runs }, (_, index) => `many-${index}`);
      yield* Effect.forEach(ids, (id) => Demo.execute(demoPayload(id)), {
        concurrency: "unbounded",
      });
      const [size] =
        yield* sql`SELECT (SELECT page_count FROM pragma_page_count) * (SELECT page_size FROM pragma_page_size) AS bytes,
        (SELECT count(*) FROM cluster_messages) AS messages, (SELECT count(*) FROM cluster_replies) AS replies`;
      return emit("many done", {
        ms: Date.now() - from,
        statements: statements.reads + statements.writes - before,
        ...size,
      });
    }
    case "resume":
      yield* Demo.resume(yield* executionId(action.id));
      return emit("resumed", { id: action.id });
    case "rows": {
      const rows = yield* sql`
        SELECT m.entity_type AS type, m.tag, m.processed, m.last_read IS NOT NULL AS claimed,
          json_extract(m.payload, '$.name') AS name, substr(r.payload, 1, 90) AS reply
        FROM cluster_messages m LEFT JOIN cluster_replies r ON r.id = m.last_reply_id ORDER BY m.rowid`;
      for (const row of rows) emit("  row", { ...row });
      return;
    }
    case "delete processed": {
      const storage = yield* MessageStorage.MessageStorage;
      const deleted = yield* storage.deleteProcessed({
        entityType: EntityType.make("Workflow/Demo"),
        completedBefore: Date.now(),
        limit: 1000,
      });
      return emit("deleted processed", { deleted });
    }
    case "clear run": {
      const storage = yield* MessageStorage.MessageStorage;
      const sharding = yield* Sharding.Sharding;
      const entityId = EntityId.make(yield* executionId(action.id));
      for (const type of ["Workflow/Demo", "Workflow/-/DurableClock"]) {
        yield* storage.clearAddress(
          EntityAddress.make({
            entityType: EntityType.make(type),
            entityId,
            shardId: sharding.getShardId(entityId, "default"),
          }),
        );
      }
      return emit("cleared run", { id: action.id });
    }
    case "sql":
      return emit("sql", { rows: yield* sql.unsafe(action.query) });
  }
});

export async function startWorker(options: WorkerOptions) {
  const settings =
    options.settings === "chosen"
      ? CHOSEN
      : options.settings === "default" || options.settings === undefined
        ? {}
        : options.settings;
  emit("starting", { node: process.versions.node, electron: process.versions["electron"] ?? null });
  const layer = Layer.mergeAll(
    options.withoutDemo ? Layer.empty : demoLayer(options.variant, options.suspendOnFailure),
    killerLayer,
    stubbornLayer,
  ).pipe(
    Layer.provideMerge(
      engineLayer(options.file, { ...settings, busyTimeout: options.busyTimeout }),
    ),
  );
  const runtime = ManagedRuntime.make(layer);
  await runtime.context();
  emit("layer built");
  const done = (async () => {
    for (const action of options.actions ?? []) {
      await runtime.runPromise(act(action) as Effect.Effect<void>);
    }
    emit("actions done");
  })();
  return {
    done,
    stop: async () => {
      emit("closing");
      await runtime.dispose();
      emit("closed");
    },
  };
}

const [, script, argument] = process.argv;
if (script?.endsWith("worker.ts") && argument) {
  const worker = await startWorker(JSON.parse(argument) as WorkerOptions);
  process.once("SIGTERM", () => void worker.stop().then(() => process.exit(0)));
  await worker.done;
}
