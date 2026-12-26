import { and, asc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { getDb } from "@clanki/db";
import { automationRuns, automations } from "@clanki/db/schema";
import { enqueueJob } from "../jobs/index.ts";
import { ontologyEventSchema, type OntologyEvent } from "@clanki/contracts/ontology/types";
import { parseUnknown } from "@clanki/contracts/zod/json";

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
    id: row.id,
    automationId: row.automationId,
    eventId: row.eventId,
    workflowInstanceId: row.workflowInstanceId,
    status: parseUnknown(automationRunStatusSchema, row.status, "Invalid automation run status"),
    definitionSnapshot: parseDefinitionSnapshot(row.definitionSnapshot),
    triggerSnapshot: parseTriggerSnapshot(row.triggerSnapshot),
    stepResults: parseStepResults(row.stepResults),
    error: row.error,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export async function listAutomationRuns(automationId: number): Promise<AutomationRunRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automationRuns)
    .where(eq(automationRuns.automationId, automationId))
    .orderBy(asc(automationRuns.startedAt));

  return rows.map((row) => toAutomationRunRecord(row));
}

export async function findAutomationRun({
  automationId,
  eventId,
}: AutomationRunJob): Promise<AutomationRunRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automationRuns)
    .where(and(eq(automationRuns.automationId, automationId), eq(automationRuns.eventId, eventId)))
    .limit(1);

  const row = rows.at(0);
  return row ? toAutomationRunRecord(row) : null;
}

/**
 * Builds the statements for a pending run and the job that executes it. Run them in one
 * batch, so neither can exist without the other. An event triggers each automation at
 * most once. When the automation was deleted in the meantime, no run is stored, and the
 * job finds nothing to do.
 */
export function automationRunStatements(
  automation: AutomationRecord,
  event: OntologyEvent,
): Array<BatchItem<"sqlite">> {
  const db = getDb();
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

export async function markAutomationRunRunning(runId: number): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({ status: "running", startedAt: new Date() })
    .where(and(eq(automationRuns.id, runId), eq(automationRuns.status, "pending")));
}

export async function persistAutomationRunStepResults(
  runId: number,
  stepResults: Record<string, unknown>,
): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({ stepResults: JSON.stringify(stepResults) })
    .where(eq(automationRuns.id, runId));
}

export async function markAutomationRunSuccess(
  runId: number,
  stepResults: Record<string, unknown>,
): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({
      status: "success",
      stepResults: JSON.stringify(stepResults),
      finishedAt: new Date(),
      error: null,
    })
    .where(eq(automationRuns.id, runId));
}

export async function markAutomationRunFailed(runId: number, message: string): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({
      status: "failed",
      error: message,
      finishedAt: new Date(),
    })
    .where(eq(automationRuns.id, runId));
}

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "success" || status === "failed" || status === "skipped";
}
