import { jsonRecordSchema } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { Db } from "@clanki/db/service";
import { McpUnavailable } from "@clanki/mcp/errors";
import { callTool, setToolApproval } from "@clanki/mcp/servers";
import { findTool, listConnectedTools, needsApproval } from "@clanki/mcp/tools";
import * as Effect from "effect/Effect";

import { defineTool } from "#/lib/agent-tools/define.ts";

import type { ToolSource } from "./source.ts";

const anyObject = toToolInput(jsonRecordSchema)["~standard"];

/**
 * The model gets the schema of the server as it is. Clanki only checks that the input is an object,
 * and leaves the rest to the server: to check it here would run what the server wrote.
 */
const toInputSchema = (schema: Record<string, unknown>) => {
  const told = () => ({ ...schema, type: "object" });
  return { "~standard": { ...anyObject, jsonSchema: { input: told, output: told } } };
};

export const createMcpTools = Effect.fnUntraced(function* (userId: string) {
  const db = yield* Db;
  const tools = yield* listConnectedTools(userId);
  return tools.map(({ name, serverId, origin, description, inputSchema }) =>
    defineTool({
      name,
      description: description ?? `The tool ${origin.tool} of ${origin.server}.`,
      inputSchema: toInputSchema(inputSchema),
      needsApproval: Effect.provideService(needsApproval(serverId, origin.tool), Db, db),
      allowAlways: Effect.provideService(
        setToolApproval(serverId, userId, { names: [origin.tool], approval: "allow" }),
        Db,
        db,
      ),
      origin,
      run: (input) =>
        Effect.map(callTool({ id: serverId, userId }, origin.tool, input), ({ text }) => text),
    }),
  );
});

export const mcpTools: ToolSource = {
  findByName: (userId, name) =>
    Effect.map(listConnectedTools(userId), (tools) => {
      const tool = tools.find((candidate) => candidate.name === name);
      return tool ? { serverId: tool.serverId, tool: tool.origin.tool } : null;
    }),
  describe: findTool,
  call: ({ serverId, userId, tool, input }) => callTool({ id: serverId, userId }, tool, input),
  // The server did not get the call.
  canCallAgain: (error) => error instanceof McpUnavailable,
};
