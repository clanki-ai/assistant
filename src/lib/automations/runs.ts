import { and, asc, eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { automationRuns } from "#/db/schema.ts";
import { parseUnknown } from "#/lib/zod/json.ts";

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

export async function listAutomationRuns(
  automationId: number,
): Promise<AutomationRunRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automationRuns)
    .where(eq(automationRuns.automationId, automationId))
    .orderBy(asc(automationRuns.startedAt));

  return rows.map(toAutomationRunRecord);
}

export async function getAutomationRunById(runId: number): Promise<AutomationRunRecord | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(automationRuns)
    .where(eq(automationRuns.id, runId))
    .limit(1);

  const row = rows.at(0);
  return row ? toAutomationRunRecord(row) : null;
}

export async function createAutomationRunRecord(
  automation: AutomationRecord,
  event: OntologyEvent,
): Promise<AutomationRunRecord | null> {
  const db = getDb();
  const now = new Date();

  try {
    const rows = await db
      .insert(automationRuns)
      .values({
        automationId: automation.id,
        eventId: event.id,
        status: "pending",
        definitionSnapshot: stringifyJson(automation.definition),
        triggerSnapshot: stringifyJson(event),
        startedAt: now,
      })
      .returning();

    const row = rows.at(0);
    return row ? toAutomationRunRecord(row) : null;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
      return null;
    }
    throw error;
  }
}

export async function markAutomationRunWorkflowInstance(
  runId: number,
  workflowInstanceId: string,
): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({ workflowInstanceId })
    .where(eq(automationRuns.id, runId));
}

export async function markAutomationRunRunning(runId: number): Promise<AutomationRunRecord | null> {
  const db = getDb();
  const rows = await db
    .update(automationRuns)
    .set({ status: "running", startedAt: new Date() })
    .where(and(eq(automationRuns.id, runId), eq(automationRuns.status, "pending")))
    .returning();

  const row = rows.at(0);
  return row ? toAutomationRunRecord(row) : await getAutomationRunById(runId);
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

export async function markAutomationRunSkipped(
  runId: number,
  stepResults: Record<string, unknown>,
): Promise<void> {
  const db = getDb();
  await db
    .update(automationRuns)
    .set({
      status: "skipped",
      stepResults: stringifyJson(stepResults),
      finishedAt: new Date(),
    })
    .where(eq(automationRuns.id, runId));
}

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "success" || status === "failed" || status === "skipped";
}
