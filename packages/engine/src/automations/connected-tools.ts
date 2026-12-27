import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { AppError } from "@clanki/contracts/errors";
import type { AutomationDefinition, CallToolStep } from "@clanki/contracts/automations/types";
import { parseJsonRecord } from "@clanki/contracts/parse";
import { mcpServers, mcpTools } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import type { NonRetryableJobError } from "../jobs/index.ts";

export type ToolSchemas = {
  input: Record<string, unknown>;
  /** Null when the server does not say what the tool answers. */
  output: Record<string, unknown> | null;
};

/** By the key of the step. */
export type StepTools = ReadonlyMap<string, ToolSchemas>;

/**
 * Does not go through the gate for the tools of the AI: the owner approved the whole automation instead.
 * Must fail with a `NonRetryableJobError` when the call can have taken effect.
 */
export type CallTool = (call: {
  userId: string;
  serverId: string;
  tool: string;
  input: Record<string, unknown>;
}) => Effect.Effect<
  { text: string; structured: Record<string, unknown> | null },
  AppError | NonRetryableJobError
>;

export const findToolSchemas = Effect.fnUntraced(function* (
  userId: string,
  { serverId, tool }: Pick<CallToolStep, "serverId" | "tool">,
) {
  const rows = yield* query((db) =>
    db
      .select({ input: mcpTools.inputSchema, output: mcpTools.outputSchema })
      .from(mcpTools)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpTools.serverId))
      .where(
        and(eq(mcpServers.userId, userId), eq(mcpServers.id, serverId), eq(mcpTools.name, tool)),
      ),
  );
  const row = rows.at(0);
  return row
    ? {
        input: parseJsonRecord(row.input),
        output: row.output === null ? null : parseJsonRecord(row.output),
      }
    : null;
});

export const findStepTools = Effect.fnUntraced(function* (
  userId: string,
  { steps }: AutomationDefinition,
) {
  const tools = new Map<string, ToolSchemas>();
  for (const step of steps) {
    const schemas = step.type === "call_tool" ? yield* findToolSchemas(userId, step) : null;
    if (schemas) {
      tools.set(step.key, schemas);
    }
  }
  return tools;
});
