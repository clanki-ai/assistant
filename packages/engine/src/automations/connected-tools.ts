import { and, eq } from "drizzle-orm";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

import type { AppError } from "@clanki/contracts/errors";
import type { AutomationDefinition, CallToolStep } from "@clanki/contracts/automations/types";
import { parseJsonRecord } from "@clanki/contracts/parse";
import { mcpServers, mcpTools } from "@clanki/db/schema";
import { type Db, query } from "@clanki/db/service";

import type { NonRetryableJobError } from "../jobs/index.ts";

export type ToolSchemas = {
  input: Record<string, unknown>;
  /** Null when the server does not say what the tool answers. */
  output: Record<string, unknown> | null;
};

/** By the key of the step. */
export type StepTools = ReadonlyMap<string, ToolSchemas>;

type ToolName = Pick<CallToolStep, "serverId" | "tool">;

/** The tools of what Clanki connects to by itself, which are not in the database. */
export const BuiltInTools = Context.Reference<{
  findSchemas: (userId: string, name: ToolName) => Effect.Effect<ToolSchemas | null, never, Db>;
}>("@clanki/engine/automations/BuiltInTools", {
  defaultValue: () => ({ findSchemas: () => Effect.succeed(null) }),
});

/**
 * Does not go through the gate for the tools of the AI: the owner approved the whole automation instead.
 * Must fail with a `NonRetryableJobError` when the call can have taken effect.
 */
export type CallTool = (call: {
  userId: string;
  serverId: string;
  tool: string;
  input: Record<string, unknown>;
  /** Stays the same when the step is tried again. */
  id: string;
  automationRunId: number;
}) => Effect.Effect<
  { text: string; structured: Record<string, unknown> | null },
  AppError | NonRetryableJobError
>;

export const findToolSchemas = Effect.fnUntraced(function* (
  userId: string,
  { serverId, tool }: ToolName,
) {
  const { findSchemas } = yield* BuiltInTools;
  const builtIn = yield* findSchemas(userId, { serverId, tool });
  if (builtIn) {
    return builtIn;
  }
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
