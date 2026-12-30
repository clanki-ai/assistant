import { and, desc, eq, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";

import { type Database, query } from "@clanki/db/service";
import { automationRuns, automations } from "@clanki/db/schema";
import { enqueueJob } from "../jobs/index.ts";
import { jsonRecordSchema, parseUnknown } from "@clanki/contracts/parse";

import { describeRunFailure } from "./run-failure.ts";
import { automationRunJob, type AutomationRunJob } from "./job.ts";
import type {
  AutomationRecord,
  AutomationRunStatus,
  AutomationRunSummary,
  CallToolStep,
  ListAutomationRunsOptions,
  RunTrigger,
  SearchAutomationRunsInput,
  TriggerEvent,
} from "@clanki/contracts/automations/types";
import {
  automationDefinitionSchema,
  triggerEventSchema,
} from "@clanki/contracts/automations/types";

const parseDefinition = (snapshot: string) =>
  parseUnknown(
    Schema.fromJsonString(automationDefinitionSchema),
    snapshot,
    "Invalid definition snapshot",
  );

const parseTrigger = (snapshot: string) =>
  parseUnknown(Schema.fromJsonString(triggerEventSchema), snapshot, "Invalid trigger snapshot");

const parseStepResults = (stepResults: string | null) =>
  parseUnknown(
    Schema.NullOr(Schema.fromJsonString(jsonRecordSchema)),
    stepResults,
    "Invalid step results",
  );

function toAutomationRunRecord(row: typeof automationRuns.$inferSelect) {
  return {
    ...row,
    definitionSnapshot: parseDefinition(row.definitionSnapshot),
    triggerSnapshot: parseTrigger(row.triggerSnapshot),
    stepResults: parseStepResults(row.stepResults),
  };
}

const summaryColumns = {
  id: automationRuns.id,
  status: automationRuns.status,
  triggerSnapshot: automationRuns.triggerSnapshot,
  error: automationRuns.error,
  startedAt: automationRuns.startedAt,
  finishedAt: automationRuns.finishedAt,
};

function toRunTrigger(event: TriggerEvent): RunTrigger {
  return event.type === "schedule"
    ? { type: event.type, scheduledAt: event.scheduledAt }
    : { type: event.type, entity: event.entity, rowId: event.rowId };
}

function toSummary<Row extends { triggerSnapshot: string }>({ triggerSnapshot, ...row }: Row) {
  return { ...row, trigger: toRunTrigger(parseTrigger(triggerSnapshot)) };
}

/** For the user, so with an error in plain words. Newest first. */
export const listAutomationRuns = Effect.fnUntraced(function* (
  automationId: number,
  { limit, beforeId }: ListAutomationRunsOptions,
) {
  const rows = yield* query((db) =>
    db
      .select({ ...summaryColumns, definitionSnapshot: automationRuns.definitionSnapshot })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.automationId, automationId),
          beforeId === undefined ? undefined : lt(automationRuns.id, beforeId),
        ),
      )
      .orderBy(desc(automationRuns.id))
      .limit(limit),
  );

  return rows.map(({ definitionSnapshot, ...row }): AutomationRunSummary => ({
    ...toSummary(row),
    error:
      row.error === null
        ? null
        : describeRunFailure(parseDefinition(definitionSnapshot).steps, row.error),
  }));
});

/** For the assistant, so with the full error and what the steps did. Newest first. */
export const searchAutomationRuns = Effect.fnUntraced(function* (
  userId: string,
  { automationId, status, limit }: SearchAutomationRunsInput,
) {
  const rows = yield* query((db) =>
    db
      .select({
        ...summaryColumns,
        automationId: automationRuns.automationId,
        automationName: automations.name,
        stepResults: automationRuns.stepResults,
      })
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

  return rows.map(({ stepResults, ...row }) => ({
    ...toSummary(row),
    stepResults: parseStepResults(stepResults),
  }));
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

/**
 * The text that a step got in the newest run before this one, or null when it called something else then.
 * A run that failed does not count, so that the next one reports the same change again.
 */
export const findPreviousText = Effect.fnUntraced(function* (
  automationId: number,
  runId: number,
  { key, serverId, tool, input }: CallToolStep,
) {
  // Without a text, the step was skipped.
  const text = sql<
    string | null
  >`json_extract(${automationRuns.stepResults}, ${`$."${key}".text`})`;
  const [previous] = yield* query((db) =>
    db
      .select({ text, definitionSnapshot: automationRuns.definitionSnapshot })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.automationId, automationId),
          lt(automationRuns.id, runId),
          eq(automationRuns.status, "success"),
          isNotNull(text),
        ),
      )
      .orderBy(desc(automationRuns.id))
      .limit(1),
  );
  if (!previous) {
    return null;
  }
  const { steps } = parseDefinition(previous.definitionSnapshot);
  const step = steps.find((candidate) => candidate.key === key);
  const isSame =
    step?.type === "call_tool" &&
    step.serverId === serverId &&
    step.tool === tool &&
    Equal.equals(step.input, input);
  return isSame ? previous.text : null;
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

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "success" || status === "failed";
}
