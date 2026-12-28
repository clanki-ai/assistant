import { CUSTOM_SERVER } from "@clanki/contracts/integrations/mcp";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";
import { jsonRecordSchema } from "@clanki/contracts/parse";
import { nonEmptyStringSchema } from "@clanki/contracts/schema";
import { toToolInput } from "@clanki/contracts/tool-input";
import { McpAlreadyConnected, McpCatalogEntryNotFound, McpToolNotFound } from "@clanki/mcp/errors";
import { callTool, listServers } from "@clanki/mcp/servers";
import { listConnectedTools } from "@clanki/mcp/tools";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { defineTool } from "./define.ts";
import { describeIcloudTool } from "./icloud.ts";

const anyObject = toToolInput(jsonRecordSchema)["~standard"];

/**
 * The model gets the schema of the server as it is. Clanki only checks that the input is an object,
 * and leaves the rest to the server: to check it here would run what the server wrote.
 */
const toInputSchema = (schema: Record<string, unknown>) => {
  const told = () => ({ ...schema, type: "object" });
  return { "~standard": { ...anyObject, jsonSchema: { input: told, output: told } } };
};

export const connectedToolNameSchema = Schema.Struct({
  name: nonEmptyStringSchema.annotate({
    description: "The name as you see it, such as notion__search",
  }),
});

export const describeConnectedTool = Effect.fnUntraced(function* (userId: string, name: string) {
  const icloudTool = yield* describeIcloudTool(userId, name);
  if (icloudTool) {
    return icloudTool;
  }
  const tools = yield* listConnectedTools(userId);
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    return yield* Effect.fail(new McpToolNotFound());
  }
  const { serverId, origin, description, inputSchema, outputSchema } = tool;
  return {
    serverId,
    server: origin.server,
    tool: origin.tool,
    description,
    inputSchema,
    outputSchema,
  };
});

export const describeServers = Effect.fnUntraced(function* (userId: string) {
  const servers = yield* listServers(userId);
  return {
    connected: servers.map(({ id, name, host, status }) => ({ id, name, host, status })),
    available: mcpCatalog
      .filter((entry) => !servers.some(({ catalogId }) => catalogId === entry.id))
      .map(({ id, name, description }) => ({ id, name, description })),
  };
});

/** Only checks it. The chat shows the card, and the user connects the server there. */
export const offerServer = Effect.fnUntraced(function* (userId: string, offered: string) {
  if (offered === CUSTOM_SERVER) {
    return { shown: true };
  }
  const servers = yield* listServers(userId);
  const server = servers.find(({ id, catalogId }) => id === offered || catalogId === offered);
  if (server?.status === "connected") {
    return yield* Effect.fail(new McpAlreadyConnected(server.name));
  }
  if (!server && !mcpCatalog.some(({ id }) => id === offered)) {
    return yield* Effect.fail(new McpCatalogEntryNotFound());
  }
  return { shown: true };
});

export const createConnectedTools = Effect.fnUntraced(function* (userId: string) {
  const tools = yield* listConnectedTools(userId);
  return tools.map(({ name, serverId, origin, description, inputSchema, needsApproval }) =>
    defineTool({
      name,
      description: description ?? `The tool ${origin.tool} of ${origin.server}.`,
      inputSchema: toInputSchema(inputSchema),
      needsApproval,
      origin,
      run: (input) =>
        Effect.map(callTool({ id: serverId, userId }, origin.tool, input), ({ text }) => text),
    }),
  );
});
