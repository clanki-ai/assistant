import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Scope from "effect/Scope";

import type { ReportError } from "@clanki/contracts/errors";
import type { Db } from "@clanki/db/service";

import { toError } from "../causes.ts";
import { clusterLayer, deleteStoredRun } from "./cluster.ts";
import { startDueRequests } from "./requests.ts";
import { Runs } from "./runs.ts";
import { makeTurns } from "./turns.ts";
import type { RunnableWorkflow } from "./workflow.ts";

const POLL_INTERVAL = "1 second";

type WorkflowsOptions<R> = {
  workflows: Array<RunnableWorkflow<R>>;
  /** The database of the engine. */
  getFile: () => string;
  onError: ReportError;
  /** For work that does not end when it is interrupted. */
  endLimit: Duration.Input;
};

/** On `globalThis`, because the dev server evaluates modules again while the work still runs. */
const holder = globalThis as typeof globalThis & {
  clankiClosingWorkflows?: Fiber.Fiber<void> | undefined;
};

/** Runs work that goes on after a restart where it was. */
export class Workflows extends Context.Service<
  Workflows,
  {
    /** Not part of the layer, because the server first cleans up at startup. */
    readonly start: Effect.Effect<void>;
    /** Not about runs that wait, for a time or an answer. */
    readonly isRunning: Effect.Effect<boolean>;
    readonly stop: (grace: Duration.Input) => Effect.Effect<void>;
  }
>()("@clanki/engine/Workflows") {
  static readonly layer = <R>(options: WorkflowsOptions<R>) =>
    Layer.effect(this, makeWorkflows(options));
}

const makeWorkflows = Effect.fnUntraced(function* <R>({
  workflows,
  getFile,
  onError,
  endLimit,
}: WorkflowsOptions<R>) {
  const services = yield* Effect.context<Db | R>();
  const byName = new Map(workflows.map(({ name, workflow }) => [name, workflow]));
  let current: { scope: Scope.Closeable; turns: Effect.Success<typeof makeTurns> } | undefined;

  const reportCause = Effect.catchCause((cause) =>
    Effect.sync(() => onError(toError(cause), { source: "workflows" })),
  );

  const deleteEndedRuns = Effect.gen(function* () {
    const { listEnded, forget } = yield* Runs;
    for (const { run, workflow } of yield* listEnded) {
      const result = yield* byName.get(workflow)?.poll(run) ?? Effect.succeedNone;
      // It marks itself as ended right before the engine saves that.
      if (Option.isSome(result) && Predicate.isTagged(result.value, "Complete")) {
        yield* deleteStoredRun(workflow, run);
        yield* forget(run);
      }
    }
  });

  // In this order: a request that is still there can be of a run that has ended.
  const poll = startDueRequests(byName).pipe(
    Effect.andThen(deleteEndedRuns),
    reportCause,
    Effect.andThen(Effect.sleep(POLL_INTERVAL)),
    Effect.forever,
  );

  const engineLayer = (takeTurn: Effect.Success<typeof makeTurns>["take"]) =>
    Layer.effectDiscard(Effect.forkScoped(poll)).pipe(
      Layer.provideMerge(Layer.mergeAll(Layer.empty, ...workflows.map(({ layer }) => layer))),
      Layer.provideMerge(Runs.layer({ onError, takeTurn })),
      Layer.provideMerge(clusterLayer(getFile())),
      Layer.provide(Layer.succeedContext(services)),
    );

  const stop = Effect.fnUntraced(function* (grace: Duration.Input) {
    if (!current) {
      return;
    }
    const { scope, turns } = current;
    current = undefined;
    yield* Effect.timeoutOption(turns.close, grace);
    // Not a child, which this would wait for when the limit has passed.
    const closing = yield* Effect.forkDetach(Scope.close(scope, Exit.void), {
      startImmediately: true,
    });
    holder.clankiClosingWorkflows = closing;
    yield* Effect.timeoutOption(Fiber.await(closing), endLimit);
  }, Effect.interruptible);

  yield* Effect.addFinalizer(() => stop(0));

  return {
    start: Effect.gen(function* () {
      const scope = yield* Scope.make();
      const turns = yield* Scope.provide(makeTurns, scope);
      current = { scope, turns };
      const start = Effect.asVoid(Layer.buildWithScope(engineLayer(turns.take), scope));

      const previous = holder.clankiClosingWorkflows;
      if (!previous || previous.pollUnsafe()) {
        yield* start;
        return;
      }
      // The work that did not end would run twice. Only a reload of the dev server gets here.
      yield* Fiber.await(previous).pipe(Effect.andThen(start), reportCause, Effect.forkIn(scope));
    }),

    isRunning: Effect.suspend(() => current?.turns.isRunning ?? Effect.succeed(false)),

    stop,
  };
});
