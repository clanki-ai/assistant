import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Workflow from "effect/workflow/Workflow";
import type { WorkflowEngine, WorkflowInstance } from "effect/workflow/WorkflowEngine";

import { toError } from "../causes.ts";
import { makeRequestedWorkflow, type RequestedWorkflow, type WorkflowRequest } from "./requests.ts";
import { Runs } from "./runs.ts";

export type RunnableWorkflow<R> = {
  name: string;
  workflow: RequestedWorkflow;
  layer: Layer.Layer<never, never, R | Runs | WorkflowEngine>;
};

/**
 * `run` begins again from the top after every wait and restart, so everything it does belongs in an
 * activity, whose result is stored under its name.
 */
export function runWorkflow<R>(
  name: string,
  run: (request: WorkflowRequest, runs: Runs["Service"]) => Effect.Effect<void, never, R>,
): RunnableWorkflow<
  Exclude<R, WorkflowEngine | WorkflowInstance | Workflow.Execution<string> | Scope.Scope>
> {
  const workflow = makeRequestedWorkflow(name);
  return {
    name,
    workflow,
    layer: Layer.unwrap(
      Effect.map(Runs, (runs) =>
        workflow.toLayer(
          Effect.fnUntraced(function* (request, runId) {
            yield* Workflow.addFinalizer(
              Effect.fnUntraced(function* (exit) {
                if (Exit.isFailure(exit)) {
                  const error = toError(exit.cause);
                  yield* runs.report(error, { source: "workflow", workflow: name, runId });
                }
                yield* runs.markEnded(runId, name);
              }),
            );
            yield* run(request, runs);
          }),
        ),
      ),
    ),
  };
}
