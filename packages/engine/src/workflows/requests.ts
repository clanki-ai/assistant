import { and, asc, eq, inArray, lte } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Workflow from "effect/workflow/Workflow";

import { workflowRequests } from "@clanki/db/schema";
import { type Database, query } from "@clanki/db/service";

/**
 * A workflow that a request can start. The engine stores the name, and finds the run by it and the key,
 * so changing a name leaves what has started behind. The payload stays text here: each workflow parses
 * it where it can report that it no longer understands it.
 */
export const makeRequestedWorkflow = (name: string) =>
  Workflow.make(name, {
    payload: { key: Schema.String, queue: Schema.NullOr(Schema.String), payload: Schema.String },
    idempotencyKey: ({ key }) => key,
  });

export type RequestedWorkflow = ReturnType<typeof makeRequestedWorkflow>;
export type WorkflowRequest = RequestedWorkflow["payloadSchema"]["Type"];

/** Does nothing when there is one with the same key. */
export const insertRequest = (
  db: Database,
  workflow: string,
  { runAt, ...request }: WorkflowRequest & { runAt: Date },
) =>
  db
    .insert(workflowRequests)
    .values({ workflow, runAt, ...request })
    .onConflictDoNothing();

const readDue = Effect.fnUntraced(function* (workflows: string[]) {
  const now = new Date(yield* Clock.currentTimeMillis);
  const due = yield* query((db) =>
    db
      .select()
      .from(workflowRequests)
      .where(and(lte(workflowRequests.runAt, now), inArray(workflowRequests.workflow, workflows)))
      .orderBy(asc(workflowRequests.runAt))
      .limit(1),
  );
  return due.at(0);
});

/**
 * Deletes a request only once the engine has saved it. When the process stops in between, the engine
 * gets it again, and knows it by its key.
 */
export const startDueRequests = Effect.fnUntraced(function* (
  workflows: ReadonlyMap<string, RequestedWorkflow>,
) {
  const names = [...workflows.keys()];
  // One at a time, so that a request can be cancelled until right before it starts.
  for (let due = yield* readDue(names); due; due = yield* readDue(names)) {
    const { workflow, key, queue, payload } = due;
    yield* (
      workflows.get(workflow)?.execute({ key, queue, payload }, { discard: true }) ?? Effect.void
    );
    yield* query((db) =>
      db
        .delete(workflowRequests)
        .where(and(eq(workflowRequests.workflow, workflow), eq(workflowRequests.key, key))),
    );
  }
});
