import { resolveDebugOption } from "@tanstack/ai/adapter-internals";

import type { AiTextAdapter } from "#/lib/ai/providers/types.ts";
import { AiPermanentError } from "#/lib/errors.ts";
import { insertRows, listRows, updateRow } from "#/lib/ontology/rows.ts";
import { withRowWriteContextAsync } from "#/lib/ontology/write-context.ts";

import { buildAgentContextPrompt } from "./context.ts";
import { evaluateStepCondition } from "./conditions.ts";
import { formatUpstreamError } from "./diagnostics.ts";
import { parseAgentOutput, toStructuredOutputJsonSchema } from "./output-schema.ts";
import { parseWebhookResponseBody } from "./response-body.ts";
import { resolveRowValues, resolveTemplateString } from "./templates.ts";
import type { AutomationStep, RunContext } from "./types.ts";

type StepOptions = {
  userId: string;
  automationRunId: number;
  signal: AbortSignal;
  /** Creates the model for one `run_agent` step. */
  createAiAdapter: () => AiTextAdapter;
};

async function runStructuredAgent(
  step: Extract<AutomationStep, { type: "run_agent" }>,
  context: RunContext,
  { signal, createAiAdapter }: StepOptions,
): Promise<Record<string, unknown>> {
  const outputSchema = step.outputSchema;
  if (!outputSchema) {
    throw new Error(`run_agent step "${step.key}" requires outputSchema for structured extraction`);
  }

  const contextBlock = await buildAgentContextPrompt(context, step.context);

  const prompt = contextBlock
    ? `${step.prompt}

${contextBlock}`
    : step.prompt;

  const adapter = createAiAdapter();

  try {
    const result = await adapter.structuredOutput({
      outputSchema: toStructuredOutputJsonSchema(outputSchema),
      chatOptions: {
        model: adapter.model,
        messages: [{ role: "user", content: prompt }],
        systemPrompts: ["You extract structured data from trigger events."],
        logger: resolveDebugOption(undefined),
        request: { signal },
      },
    });

    return parseAgentOutput(result.data, outputSchema);
  } catch (error) {
    if (error instanceof AiPermanentError) {
      throw error;
    }
    throw new Error(`run_agent step "${step.key}" failed: ${formatUpstreamError(error)}`, {
      cause: error,
    });
  }
}

async function runAgent(
  step: Extract<AutomationStep, { type: "run_agent" }>,
  context: RunContext,
  options: StepOptions,
): Promise<Record<string, unknown>> {
  const hasTools = step.tools !== undefined && step.tools.length > 0;
  const hasOutputSchema = step.outputSchema !== undefined;

  if (hasTools) {
    throw new Error(
      `run_agent step "${step.key}" with tools is not implemented yet; use outputSchema-only steps for now`,
    );
  }

  if (hasOutputSchema) {
    return runStructuredAgent(step, context, options);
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

const WEBHOOK_TIMEOUT_MS = 10 * 60 * 1000;

async function runWebhook(
  step: Extract<AutomationStep, { type: "webhook" }>,
  context: RunContext,
  signal: AbortSignal,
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
    signal: AbortSignal.any([signal, AbortSignal.timeout(WEBHOOK_TIMEOUT_MS)]),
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
  options: StepOptions,
): Promise<Record<string, unknown>> {
  if (!evaluateStepCondition(step.when, context)) {
    return { skipped: true };
  }

  switch (step.type) {
    case "run_agent":
      return runAgent(step, context, options);
    case "insert_row":
      return runInsertRow(step, context, options.userId, options.automationRunId);
    case "update_row":
      return runUpdateRow(step, context, options.userId, options.automationRunId);
    case "upsert_row":
      return runUpsertRow(step, context, options.userId, options.automationRunId);
    case "webhook":
      return runWebhook(step, context, options.signal);
    default:
      throw new Error(`Unsupported automation step type`);
  }
}
