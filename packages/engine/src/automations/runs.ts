import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@clanki/db";
import { announce } from "@clanki/db/changes";
import { query } from "@clanki/db/service";
import { automationRuns, automations } from "@clanki/db/schema";
import { enqueueJob } from "../jobs/index.ts";
import { jsonRecordSchema, parseUnknown } from "@clanki/contracts/parse";

import { topics } from "@clanki/contracts/topics";
import { describeRunFailure } from "./run-failure.ts";
import { automationRunJob, type AutomationRunJob } from "./job.ts";
import type {
  AutomationRecord,
  AutomationRunRecord,
  AutomationRunStatus,
  SearchAutomationRunsInput,
  TriggerEvent,
} from "@clanki/contracts/automations/types";
import {
  automationDefinitionSchema,
  triggerEventSchema,
} from "@clanki/contracts/automations/types";

function toAutomationRunRecord(row: typeof automationRuns.$inferSelect): AutomationRunRecord {
  return {
    ...row,
    definitionSnapshot: parseUnknown(
      Schema.fromJsonString(automationDefinitionSchema),
      row.definitionSnapshot,
      "Invalid definition snapshot",
    ),
    triggerSnapshot: parseUnknown(
      Schema.fromJsonString(triggerEventSchema),
      row.triggerSnapshot,
      "Invalid trigger snapshot",
    ),
    stepResults: parseUnknown(
      Schema.NullOr(Schema.fromJsonString(jsonRecordSchema)),
      row.stepResults,
      "Invalid step results",
    ),
  };
}

/** For the user, so with an error in plain words. */
export const listAutomationRuns = Effect.fnUntraced(function* (automationId: number) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.automationId, automationId))
      .orderBy(asc(automationRuns.id)),
  );

  return rows.map((row) => {
    const run = toAutomationRunRecord(row);
    const { error, definitionSnapshot } = run;
    return {
      ...run,
      error: error === null ? null : describeRunFailure(definitionSnapshot.steps, error),
    };
  });
});

/**
 * For the assistant, so with the full error. Newest first, and without the definition, which is long
 * and which the automation has too.
 */
export const searchAutomationRuns = Effect.fnUntraced(function* (
  userId: string,
  { automationId, status, limit }: SearchAutomationRunsInput,
) {
  const rows = yield* query((db) =>
    db
      .select({ run: automationRuns, automationName: automations.name })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId))
      .where(
        and(
          eq(automations.userId, userId),
          automationId === undefined ? undefined : eq(automationRuns.automationId, automationId),
          status === undefined ? undefined : eq(automationRuns.status, status),
        ),
      )
      .orderBy(desc(automationRuns.id))
      .limit(limit),
  );

  return rows.map(({ run, automationName }) => {
    const { definitionSnapshot: _, ...record } = toAutomationRunRecord(run);
    return { ...record, automationName };
  });
});

export const findAutomationRun = Effect.fnUntraced(function* ({
  automationId,
  eventId,
}: AutomationRunJob) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automationRuns)
      .where(
        and(eq(automationRuns.automationId, automationId), eq(automationRuns.eventId, eventId)),
      )
      .limit(1),
  );

  const row = rows.at(0);
  return row ? toAutomationRunRecord(row) : null;
});

export const findLatestAutomationRun = Effect.fnUntraced(function* (automationId: number) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.automationId, automationId))
      .orderBy(desc(automationRuns.id))
      .limit(1),
  );

  const row = rows.at(0);
  return row ? toAutomationRunRecord(row) : null;
});

// Run these in one batch, so that a run and its job never exist without each other. Whoever does also
// announces the runs of the automation.
export function automationRunStatements(
  db: Database,
  automation: AutomationRecord,
  event: TriggerEvent,
  onlyIf?: SQL,
): [BatchItem<"sqlite">, BatchItem<"sqlite">] {
  const jobId = `${automationRunJob.name}:${automation.id}:${event.id}`;

  return [
    db
      .insert(automationRuns)
      // Not `values()`, which fails when the automation was just deleted, and the row with it.
      .select(
        db
          .select({
            id: sql<null>`NULL`.as("id"),
            automationId: automations.id,
            eventId: sql`${event.id}`.as("event_id"),
            status: sql`'pending'`.as("status"),
            definitionSnapshot: sql`${JSON.stringify(automation.definition)}`.as(
              "definition_snapshot",
            ),
            triggerSnapshot: sql`${JSON.stringify(event)}`.as("trigger_snapshot"),
            stepResults: sql`NULL`.as("step_results"),
            error: sql`NULL`.as("error"),
            startedAt: sql`NULL`.as("started_at"),
            finishedAt: sql`NULL`.as("finished_at"),
          })
          .from(automations)
          .where(and(eq(automations.id, automation.id), onlyIf)),
      )
      .onConflictDoNothing(),
    enqueueJob(
      db,
      automationRunJob,
      { automationId: automation.id, eventId: event.id },
      { id: jobId },
    ),
  ];
}

const moveRun = (
  runId: number,
  changes: Partial<typeof automationRuns.$inferInsert>,
  onlyWhile?: AutomationRunStatus,
) =>
  query(async (db) => {
    const moved = await db
      .update(automationRuns)
      .set(changes)
      .where(
        and(
          eq(automationRuns.id, runId),
          onlyWhile ? eq(automationRuns.status, onlyWhile) : undefined,
        ),
      )
      .returning({ automationId: automationRuns.automationId });
    // None when a run that failed before is tried again.
    for (const { automationId } of moved) {
      announce([topics.automationRuns(automationId)]);
    }
  });

export const markAutomationRunRunning = (runId: number) =>
  moveRun(runId, { status: "running", startedAt: new Date() }, "pending");

export const persistAutomationRunStepResults = (
  runId: number,
  stepResults: Record<string, unknown>,
) =>
  query((db) =>
    db
      .update(automationRuns)
      .set({ stepResults: JSON.stringify(stepResults) })
      .where(eq(automationRuns.id, runId)),
  );

export const markAutomationRunSuccess = (runId: number) =>
  moveRun(runId, { status: "success", finishedAt: new Date() });

export const markAutomationRunFailed = (runId: number, message: string) =>
  moveRun(runId, { status: "failed", error: message, finishedAt: new Date() });

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "success" || status === "failed";
}
