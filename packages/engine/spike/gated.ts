/* oxlint-disable array-callback-return, effecttsgo/unstable-api-usage, no-promise-executor-return, no-restricted-properties, typescript/no-invalid-void-type, typescript/strict-void-return, unicorn/no-process-exit, unicorn/no-unreadable-array-destructuring -- throwaway experiment, never merged */
/** Throwaway: building the layer begins nothing. `start` builds the engine, `stop` has a limit. */
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import type { WorkflowEngine } from "effect/workflow/WorkflowEngine";

import { CHOSEN, engineLayer } from "./engine.ts";
import { emit, Stubborn, stubbornLayer } from "./workflows.ts";

export class Workflows extends Context.Service<
  Workflows,
  {
    readonly start: Effect.Effect<void>;
    readonly stop: (limit: Duration.Input) => Effect.Effect<"stopped" | "gave up">;
    readonly use: <A, E>(effect: Effect.Effect<A, E, WorkflowEngine>) => Effect.Effect<A, E>;
  }
>()("spike/Workflows") {
  static readonly layer = (file: string) =>
    Layer.effect(
      this,
      Effect.sync(() => {
        const scope = Scope.makeUnsafe();
        let engine: Context.Context<WorkflowEngine> | undefined;
        return {
          start: Layer.buildWithScope(
            stubbornLayer.pipe(Layer.provideMerge(engineLayer(file, CHOSEN))),
            scope,
          ).pipe(
            Effect.orDie,
            Effect.map((context) => {
              engine = context;
            }),
          ),
          // Not a child, which would be waited for when the limit has passed.
          stop: (limit) =>
            Effect.gen(function* () {
              const closing = yield* Effect.forkDetach(Scope.close(scope, Exit.void));
              const ended = yield* Effect.timeoutOption(
                Effect.callback<void>((resume) => {
                  closing.addObserver(() => resume(Effect.void));
                }),
                limit,
              );
              return Option.isSome(ended) ? "stopped" : "gave up";
            }),
          use: (effect) =>
            engine ? Effect.provide(effect, engine) : Effect.die(new Error("Not started")),
        };
      }),
    );
}

const [, , file = "", id = ""] = process.argv;
const runtime = ManagedRuntime.make(Workflows.layer(file));
await runtime.context();
emit("layer built");
await new Promise((resolve) => setTimeout(resolve, 2000));
emit("cleanup done");
await runtime.runPromise(Workflows.use((workflows) => workflows.start));
emit("started");
if (id) {
  await runtime.runPromise(
    Workflows.use(({ use }) =>
      use(Stubborn.execute({ id, ends: "never", ms: 40_000 }, { discard: true })),
    ),
  );
}
await new Promise((resolve) => setTimeout(resolve, 1000));
emit("closing");
emit(await runtime.runPromise(Workflows.use((workflows) => workflows.stop("5 seconds"))));
if (process.argv[4] === "reload") {
  // What a reload of the dev server does: this process goes on with a new engine.
  const next = ManagedRuntime.make(Workflows.layer(file));
  await next.runPromise(Workflows.use((workflows) => workflows.start));
  emit("a second engine started");
  await new Promise((resolve) => setTimeout(resolve, 3000));
}
process.exit(0);
