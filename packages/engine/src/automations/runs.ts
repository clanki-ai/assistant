import { and, asc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { Database } from "@clanki/db";
import { query } from "@clanki/db/service";
import { automationRuns, automations } from "@clanki/db/schema";
import { enqueueJob } from "../jobs/index.ts";
import { ontologyEventSchema, type OntologyEvent } from "@clanki/contracts/ontology/types";
import { parseUnknown } from "@clanki/contracts/parse";

import { isRecord } from "./is-record.ts";
import { automationRunJob, type AutomationRunJob } from "./job.ts";
import type {
  AutomationDefinition,
  AutomationRecord,
  AutomationRunRecord,
  AutomationRunStatus,
} from "@clanki/contracts/automations/types";
import {
  automationDefinitionSchema,
  automationRunStatusSchema,
} from "@clanki/contracts/automations/types";

function parseDefinitionSnapshot(value: string): AutomationDefinition {
  const parsed: unknown = JSON.parse(value);
  return parseUnknown(automationDefinitionSchema, parsed, "Invalid definition snapshot");
}

function parseTriggerSnapshot(value: string): OntologyEvent {
  const parsed: unknown = JSON.parse(value);
  return parseUnknown(ontologyEventSchema, parsed, "Invalid trigger snapshot");
}

function parseStepResults(value: string | null): Record<string, unknown> | null {
  if (!value) {
    return null;
  }
  const parsed: unknown = JSON.parse(value);
  return isRecord(parsed) ? parsed : null;
}

function toAutomationRunRecord(row: typeof automationRuns.$inferSelect): AutomationRunRecord {
  return {
    ...row,
    status: parseUnknown(automationRunStatusSchema, row.status, "Invalid automation run status"),
    definitionSnapshot: parseDefinitionSnapshot(row.definitionSnapshot),
    triggerSnapshot: parseTriggerSnapshot(row.triggerSnapshot),
    stepResults: parseStepResults(row.stepResults),
  };
}

export const listAutomationRuns = Effect.fnUntraced(function* (automationId: number) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(automationRuns)
      .where(eq(automationRuns.automationId, automationId))
      .orderBy(asc(automationRuns.startedAt)),
  );

  return rows.map((row) => toAutomationRunRecord(row));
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

/**
 * Builds the statements for a pending run and the job that executes it. Run them in one
 * batch, so neither can exist without the other. An event triggers each automation at
 * most once. When the automation was deleted in the meantime, no run is stored, and the
 * job finds nothing to do.
 */
export function automationRunStatements(
  db: Database,
  automation: AutomationRecord,
  event: OntologyEvent,
): Array<BatchItem<"sqlite">> {
  const jobId = `${automationRunJob.name}:${automation.id}:${event.id}`;

  return [
    db
      .insert(automationRuns)
      .select(
        db
          .select({
            id: sql<null>`NULL`.as("id"),
            automationId: automations.id,
            eventId: sql`${event.id}`.as("event_id"),
            workflowInstanceId: sql`${jobId}`.as("workflow_instance_id"),
            status: sql`'pending'`.as("status"),
            definitionSnapshot: sql`${JSON.stringify(automation.definition)}`.as(
              "definition_snapshot",
            ),
            triggerSnapshot: sql`${JSON.stringify(event)}`.as("trigger_snapshot"),
            stepResults: sql`NULL`.as("step_results"),
            error: sql`NULL`.as("error"),
            startedAt: sql`${sql.param(new Date(), automationRuns.startedAt)}`.as("started_at"),
            finishedAt: sql`NULL`.as("finished_at"),
          })
          .from(automations)
          .where(eq(automations.id, automation.id)),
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

const updateRun = (
  runId: number,
  changes: Partial<typeof automationRuns.$inferInsert>,
  onlyWhile?: AutomationRunStatus,
) =>
  query((db) =>
    db
      .update(automationRuns)
      .set(changes)
      .where(
        and(
          eq(automationRuns.id, runId),
          onlyWhile ? eq(automationRuns.status, onlyWhile) : undefined,
        ),
      ),
  );

export const markAutomationRunRunning = (runId: number) =>
  updateRun(runId, { status: "running", startedAt: new Date() }, "pending");

export const persistAutomationRunStepResults = (
  runId: number,
  stepResults: Record<string, unknown>,
) => updateRun(runId, { stepResults: JSON.stringify(stepResults) });

export const markAutomationRunSuccess = (runId: number, stepResults: Record<string, unknown>) =>
  updateRun(runId, {
    status: "success",
    stepResults: JSON.stringify(stepResults),
    finishedAt: new Date(),
    error: null,
  });

export const markAutomationRunFailed = (runId: number, message: string) =>
  updateRun(runId, { status: "failed", error: message, finishedAt: new Date() });

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "success" || status === "failed" || status === "skipped";
}
