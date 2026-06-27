import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";

import { getAuth } from "#/lib/auth.ts";
import { parsePositiveIntFromNumber } from "#/lib/api/params.ts";

import { getAutomationById, listAutomations } from "./registry.ts";
import { listAutomationRuns } from "./runs.ts";
import type { AutomationRecord, AutomationRunRecord } from "./types.ts";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

export type AutomationPageRecord = {
  id: number;
  userId: string;
  name: string;
  description: string | null;
  enabled: boolean;
  definition: JsonValue;
  createdAt: Date;
  updatedAt: Date;
};

export type AutomationRunPageRecord = {
  id: number;
  automationId: number;
  eventId: string;
  workflowInstanceId: string | null;
  status: AutomationRunRecord["status"];
  definitionSnapshot: JsonValue;
  triggerSnapshot: JsonValue;
  stepResults: JsonValue | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
};

async function requireSessionUserId(): Promise<string> {
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  const userId = session?.user.id;
  if (!userId) {
    throw new Error("Unauthorized");
  }
  return userId;
}

function toJsonValue(value: unknown): JsonValue {
  return jsonValueSchema.parse(JSON.parse(JSON.stringify(value)));
}

function toAutomationPageRecord(automation: AutomationRecord): AutomationPageRecord {
  return {
    id: automation.id,
    userId: automation.userId,
    name: automation.name,
    description: automation.description,
    enabled: automation.enabled,
    definition: toJsonValue(automation.definition),
    createdAt: automation.createdAt,
    updatedAt: automation.updatedAt,
  };
}

function toAutomationRunPageRecord(run: AutomationRunRecord): AutomationRunPageRecord {
  return {
    id: run.id,
    automationId: run.automationId,
    eventId: run.eventId,
    workflowInstanceId: run.workflowInstanceId,
    status: run.status,
    definitionSnapshot: toJsonValue(run.definitionSnapshot),
    triggerSnapshot: toJsonValue(run.triggerSnapshot),
    stepResults: run.stepResults ? toJsonValue(run.stepResults) : null,
    error: run.error,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}

export const loadAutomationsIndex = createServerFn({ method: "GET" }).handler(async () => {
  const userId = await requireSessionUserId();
  const automations = await listAutomations(userId);
  return {
    automations: automations.map(toAutomationPageRecord),
  };
});

export const loadAutomationDetail = createServerFn({ method: "GET" })
  .validator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const automationId = parsePositiveIntFromNumber(data.id);
    if (automationId === null) {
      throw notFound();
    }

    const userId = await requireSessionUserId();
    const automation = await getAutomationById(automationId, userId);
    if (!automation) {
      throw notFound();
    }

    return {
      automation: toAutomationPageRecord(automation),
    };
  });

export const loadAutomationRuns = createServerFn({ method: "GET" })
  .validator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const automationId = parsePositiveIntFromNumber(data.id);
    if (automationId === null) {
      throw notFound();
    }

    const userId = await requireSessionUserId();
    const automation = await getAutomationById(automationId, userId);
    if (!automation) {
      throw notFound();
    }

    const runs = await listAutomationRuns(automationId);
    return {
      automation: toAutomationPageRecord(automation),
      runs: runs.map(toAutomationRunPageRecord),
    };
  });
