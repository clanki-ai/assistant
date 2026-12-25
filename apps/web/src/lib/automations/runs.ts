import { and, asc, eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { automationRuns } from "#/db/schema.ts";
import { enqueueJob } from "#/jobs/index.ts";
import { parseUnknown } from "#/lib/zod/json.ts";

import { automationRunJob, type AutomationRunJob } from "./job.ts";
import type {
  AutomationDefinition,
  AutomationRecord,
  AutomationRunRecord,
  AutomationRunStatus,
  OntologyEvent,
} from "./types.ts";
import {
  automationDefinitionSchema,
  automationRunStatusSchema,
  ontologyEventSchema,
} from "./types.ts";
import { stringifyJson } from "./serialize.ts";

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

  return rows.map(toAutomationRunRecord);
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
 * Stores a pending run together with the job that executes it, so neither can
 * exist without the other. An event triggers each automation at most once.
 */
export async function createAutomationRun(
  automation: AutomationRecord,
  event: OntologyEvent,
): Promise<void> {
  const db = getDb();
  const jobId = `${automationRunJob.name}:${automation.id}:${event.id}`;

  await db.batch([
    db
      .insert(automationRuns)
      .values({
        automationId: automation.id,
        eventId: event.id,
        workflowInstanceId: jobId,
        status: "pending",
        definitionSnapshot: stringifyJson(automation.definition),
        triggerSnapshot: stringifyJson(event),
        startedAt: new Date(),
      })
      .onConflictDoNothing(),
    enqueueJob(
      db,
      automationRunJob,
      { automationId: automation.id, eventId: event.id },
      { id: jobId },
    ),
  ]);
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
    .set({ stepResults: stringifyJson(stepResults) })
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
      stepResults: stringifyJson(stepResults),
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
