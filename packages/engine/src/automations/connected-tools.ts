import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

import type { AppError } from "@clanki/contracts/errors";
import type { AutomationDefinition, CallToolStep } from "@clanki/contracts/automations/types";

import type { NonRetryableJobError } from "../jobs/index.ts";

export type ToolSchemas = {
  input: Record<string, unknown>;
  /** Null when the server does not say what the tool answers. */
  output: Record<string, unknown> | null;
  /** For what `input` cannot say: why the input of a step is wrong as it is written, or null. */
  checkInput?: (input: Record<string, unknown>) => string | null;
};

/** By the key of the step. */
export type StepTools = ReadonlyMap<string, ToolSchemas>;

export type ToolName = Pick<CallToolStep, "serverId" | "tool">;

export type ToolCall = ToolName & {
  userId: string;
  input: Record<string, unknown>;
  /** Stays the same when the step is tried again. */
  id: string;
  automationRunId: number;
};

export type ToolAnswer = { text: string; structured: Record<string, unknown> | null };

/** The tools of everything that Clanki is connected to, which only the app around this knows. */
export class ConnectedTools extends Context.Service<
  ConnectedTools,
  {
    /** Null for a tool that the user does not have. */
    readonly describe: (userId: string, name: ToolName) => Effect.Effect<ToolSchemas | null>;
    /**
     * Does not go through the gate for the tools of the AI: the owner approved the whole automation
     * instead. Must fail with a `NonRetryableJobError` when the call can have taken effect.
     */
    readonly call: (call: ToolCall) => Effect.Effect<ToolAnswer, AppError | NonRetryableJobError>;
  }
>()("@clanki/engine/automations/ConnectedTools") {}

export const findStepTools = Effect.fnUntraced(function* (
  userId: string,
  { steps }: AutomationDefinition,
) {
  const { describe } = yield* ConnectedTools;
  const tools = new Map<string, ToolSchemas>();
  for (const step of steps) {
    const schemas = step.type === "call_tool" ? yield* describe(userId, step) : null;
    if (schemas) {
      tools.set(step.key, schemas);
    }
  }
  return tools;
});
