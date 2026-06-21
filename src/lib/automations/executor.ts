import { env } from "cloudflare:workers";

import { DEFAULT_CHAT_MODEL } from "#/lib/ai/models.ts";
import { insertRows, listRows, updateRow } from "#/lib/ontology/rows.ts";

import { evaluateStepCondition } from "./conditions.ts";
import { parseAgentOutput } from "./output-schema.ts";
import { parseWebhookResponseBody } from "./response-body.ts";
import { resolveRowValues, resolveTemplateString } from "./templates.ts";
import type { AutomationStep, RunContext } from "./types.ts";
import { withRowWriteContextAsync } from "./write-context.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const parsed: unknown = JSON.parse(withoutFence);
  if (!isRecord(parsed)) {
    throw new Error("AI response was not a JSON object");
  }

  return parsed;
}

function readAiResponseText(response: unknown): string {
  if (typeof response === "string") {
    return response;
  }

  if (isRecord(response) && typeof response.response === "string") {
    return response.response;
  }

  return JSON.stringify(response);
}

async function runStructuredAgent(
  step: Extract<AutomationStep, { type: "run_agent" }>,
  context: RunContext,
): Promise<Record<string, unknown>> {
  const outputSchema = step.outputSchema;
  if (!outputSchema) {
    throw new Error(`run_agent step "${step.key}" requires outputSchema for structured extraction`);
  }

  const rowSummary = step.includeTriggerRow ? JSON.stringify(context.trigger.row, null, 2) : "{}";

  const prompt = `${step.prompt}

Trigger entity: ${context.trigger.entity}
Trigger row:
${rowSummary}

Respond with a single JSON object matching this shape:
${JSON.stringify(outputSchema, null, 2)}`;

  const response = await env.AI.run(DEFAULT_CHAT_MODEL, {
    messages: [
      {
        role: "system",
        content: "You extract structured data. Reply with valid JSON only, no markdown.",
      },
      { role: "user", content: prompt },
    ],
  });

  const text = readAiResponseText(response);
  const parsed = extractJsonObject(text);

  return parseAgentOutput(parsed, outputSchema);
}

async function runAgent(
  step: Extract<AutomationStep, { type: "run_agent" }>,
  context: RunContext,
): Promise<Record<string, unknown>> {
  const hasTools = step.tools !== undefined && step.tools.length > 0;
  const hasOutputSchema = step.outputSchema !== undefined;

  if (hasTools) {
    throw new Error(
      `run_agent step "${step.key}" with tools is not implemented yet; use outputSchema-only steps for now`,
    );
  }

  if (hasOutputSchema) {
    return runStructuredAgent(step, context);
  }

  throw new Error(`run_agent step "${step.key}" requires outputSchema and/or tools`);
}

async function runInsertRow(
  step: Extract<AutomationStep, { type: "insert_row" }>,
  context: RunContext,
  userId: string,
  automationRunId: number,
): Promise<Record<string, unknown>> {
  const values = resolveRowValues(context, step.values);

  const rows = await withRowWriteContextAsync(
    {
      source: { type: "automation", userId, automationRunId },
    },
    () => insertRows(step.entity, [values]),
  );

  const row = rows.at(0);
  if (!row) {
    throw new Error(`insert_row failed for entity "${step.entity}"`);
  }

  return { row, created: true };
}

async function runUpdateRow(
  step: Extract<AutomationStep, { type: "update_row" }>,
  context: RunContext,
  userId: string,
  automationRunId: number,
): Promise<Record<string, unknown>> {
  const values = resolveRowValues(context, step.values);
  const rowIdSource =
    typeof step.rowId === "number"
      ? step.rowId
      : Number.parseInt(resolveTemplateString(context, step.rowId), 10);

  if (!Number.isInteger(rowIdSource) || rowIdSource <= 0) {
    throw new Error(`Invalid row id for update_row step "${step.key}"`);
  }

  const row = await withRowWriteContextAsync(
    {
      source: { type: "automation", userId, automationRunId },
    },
    () => updateRow(step.entity, rowIdSource, values),
  );

  return { row, updated: true };
}

async function runUpsertRow(
  step: Extract<AutomationStep, { type: "upsert_row" }>,
  context: RunContext,
  userId: string,
  automationRunId: number,
): Promise<Record<string, unknown>> {
  const matchOn = resolveRowValues(context, step.matchOn);
  const values = resolveRowValues(context, { ...matchOn, ...step.values });

  const existing = await listRows(step.entity, { filters: matchOn, limit: 1 });
  const existingRow = existing.at(0);

  if (existingRow && typeof existingRow.id === "number") {
    const existingRowId = existingRow.id;
    const row = await withRowWriteContextAsync(
      {
        source: { type: "automation", userId, automationRunId },
      },
      () => updateRow(step.entity, existingRowId, values),
    );
    return { row, created: false };
  }

  const rows = await withRowWriteContextAsync(
    {
      source: { type: "automation", userId, automationRunId },
    },
    () => insertRows(step.entity, [values]),
  );

  const row = rows.at(0);
  if (!row) {
    throw new Error(`upsert_row failed for entity "${step.entity}"`);
  }

  return { row, created: true };
}

async function runWebhook(
  step: Extract<AutomationStep, { type: "webhook" }>,
  context: RunContext,
): Promise<Record<string, unknown>> {
  const response = await fetch(step.url, {
    method: step.method,
    headers: {
      "content-type": "application/json",
      ...step.headers,
    },
    body: JSON.stringify({
      trigger: context.trigger,
      steps: context.steps,
    }),
  });

  if (!response.ok) {
    throw new Error(`Webhook failed with status ${response.status}`);
  }

  const bodyText = await response.text();

  return { status: response.status, body: parseWebhookResponseBody(bodyText) };
}

export async function executeAutomationStep(
  step: AutomationStep,
  context: RunContext,
  options: { userId: string; automationRunId: number },
): Promise<Record<string, unknown>> {
  if (!evaluateStepCondition(step.when, context)) {
    return { skipped: true };
  }

  switch (step.type) {
    case "run_agent":
      return runAgent(step, context);
    case "insert_row":
      return runInsertRow(step, context, options.userId, options.automationRunId);
    case "update_row":
      return runUpdateRow(step, context, options.userId, options.automationRunId);
    case "upsert_row":
      return runUpsertRow(step, context, options.userId, options.automationRunId);
    case "webhook":
      return runWebhook(step, context);
    default:
      throw new Error(`Unsupported automation step type`);
  }
}
