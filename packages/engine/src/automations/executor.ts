import * as Effect from "effect/Effect";

import type { AutomationStep, RunContext } from "@clanki/contracts/automations/types";
import { AI_NOT_CONFIGURED, AiPermanentError, isAppError } from "@clanki/contracts/errors";
import { insertRows, listRows, updateRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { NonRetryableJobError } from "../jobs/index.ts";
import { evaluateStepCondition } from "./conditions.ts";
import { buildAgentContextPrompt } from "./context.ts";
import { formatUpstreamError } from "./diagnostics.ts";
import { StepFailed } from "./errors.ts";
import { parseAgentOutput, toStructuredOutputJsonSchema } from "./output-schema.ts";
import { parseWebhookResponseBody } from "./response-body.ts";
import { resolveRowId, resolveRowValues } from "./templates.ts";

/** Has a model answer in the shape of a JSON Schema. The answer is not checked yet. */
export type GenerateStructured = (options: {
  systemPrompt: string;
  prompt: string;
  schema: Record<string, unknown>;
  signal: AbortSignal;
}) => Promise<unknown>;

type StepOptions = {
  userId: string;
  automationRunId: number;
  generate: GenerateStructured;
};

type AgentStep = Extract<AutomationStep, { type: "run_agent" }>;

function toAnswerError({ key }: AgentStep, cause: unknown): NonRetryableJobError | StepFailed {
  if (cause instanceof AiPermanentError) {
    return new NonRetryableJobError(cause.message, { cause });
  }
  if (isAppError(cause)) {
    const { code, message } = cause;
    return code === AI_NOT_CONFIGURED
      ? new NonRetryableJobError(message, { cause })
      : new StepFailed(message, { cause });
  }
  const message = `run_agent step "${key}" failed: ${formatUpstreamError(cause)}`;
  return new StepFailed(message, { cause });
}

/** An interruption waits until the vendor's program has ended, or a new try could run next to it. */
const ask = (
  step: AgentStep,
  generate: GenerateStructured,
  question: Omit<Parameters<GenerateStructured>[0], "signal">,
) =>
  Effect.callback<unknown, NonRetryableJobError | StepFailed>((resume, signal) => {
    const asking = generate({ ...question, signal }).then(
      (answer) => resume(Effect.succeed(answer)),
      (error: unknown) => resume(Effect.fail(toAnswerError(step, error))),
    );
    return Effect.promise(() => asking);
  });

const runAgent = Effect.fnUntraced(function* (
  step: AgentStep,
  context: RunContext,
  { generate }: StepOptions,
) {
  if (step.tools !== undefined && step.tools.length > 0) {
    return yield* Effect.fail(
      new StepFailed(
        `run_agent step "${step.key}" with tools is not implemented yet; use outputSchema-only steps for now`,
      ),
    );
  }

  const { outputSchema } = step;
  if (outputSchema === undefined) {
    return yield* Effect.fail(
      new StepFailed(`run_agent step "${step.key}" requires outputSchema and/or tools`),
    );
  }

  const contextBlock = yield* buildAgentContextPrompt(context, step.context);
  const answer = yield* Effect.interruptible(
    ask(step, generate, {
      systemPrompt: "You extract structured data from trigger events.",
      prompt: contextBlock ? `${step.prompt}\n\n${contextBlock}` : step.prompt,
      schema: toStructuredOutputJsonSchema(outputSchema),
    }),
  );
  return yield* parseAgentOutput(answer, outputSchema).pipe(
    Effect.mapError((error) => toAnswerError(step, new Error(error.message))),
  );
});

const runInsertRow = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "insert_row" }>,
  context: RunContext,
) {
  const values = resolveRowValues(context, step.values);
  const [row] = yield* insertRows(step.entity, [values]);

  return { row, created: true };
});

const runUpdateRow = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "update_row" }>,
  context: RunContext,
) {
  const values = resolveRowValues(context, step.values);
  const rowId = resolveRowId(context, step.rowId);
  if (rowId === null) {
    return yield* Effect.fail(new StepFailed(`Invalid row id for update_row step "${step.key}"`));
  }
  const row = yield* updateRow(step.entity, rowId, values);

  return { row, updated: true };
});

const runUpsertRow = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "upsert_row" }>,
  context: RunContext,
) {
  const matchOn = resolveRowValues(context, step.matchOn);
  const values = resolveRowValues(context, { ...matchOn, ...step.values });

  const existing = yield* listRows(step.entity, { filters: matchOn, limit: 1 });
  const existingRow = existing.at(0);

  if (existingRow) {
    const row = yield* updateRow(step.entity, existingRow.id, values);
    return { row, created: false };
  }

  const [row] = yield* insertRows(step.entity, [values]);

  return { row, created: true };
});

const WEBHOOK_TIMEOUT = "10 minutes";

const runWebhook = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "webhook" }>,
  context: RunContext,
) {
  const call = Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(step.url, {
        method: step.method,
        headers: { "content-type": "application/json", ...step.headers },
        body: JSON.stringify({ trigger: context.trigger, steps: context.steps }),
        signal,
      });
      // An error can come with a body that never ends.
      return { status: response.status, text: response.ok ? await response.text() : null };
    },
    catch: (cause) =>
      new StepFailed(cause instanceof Error ? cause.message : "Webhook failed", { cause }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: WEBHOOK_TIMEOUT,
      orElse: () => Effect.fail(new StepFailed(`Webhook did not answer within ${WEBHOOK_TIMEOUT}`)),
    }),
  );
  const { status, text } = yield* Effect.interruptible(call);
  if (text === null) {
    return yield* Effect.fail(new StepFailed(`Webhook failed with status ${status}`));
  }

  return { status, body: parseWebhookResponseBody(text) };
});

/** Only waiting for others can be interrupted, not a write. */
export const executeAutomationStep = Effect.fn("executeAutomationStep")(function* (
  step: AutomationStep,
  context: RunContext,
  options: StepOptions,
) {
  if (!evaluateStepCondition(step.when, context)) {
    return { skipped: true };
  }

  const { userId, automationRunId } = options;
  const asAutomation = Effect.provideService(RowSource, {
    type: "automation",
    userId,
    automationRunId,
  });

  switch (step.type) {
    case "run_agent":
      return yield* runAgent(step, context, options);
    case "insert_row":
      return yield* runInsertRow(step, context).pipe(asAutomation);
    case "update_row":
      return yield* runUpdateRow(step, context).pipe(asAutomation);
    case "upsert_row":
      return yield* runUpsertRow(step, context).pipe(asAutomation);
    case "webhook":
      return yield* runWebhook(step, context);
    default:
      return yield* Effect.fail(new StepFailed("Unsupported automation step type"));
  }
}, Effect.uninterruptible);
