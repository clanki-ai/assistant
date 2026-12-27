import { jsonRecordSchema } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { callTool } from "@clanki/mcp/servers";
import { listConnectedTools } from "@clanki/mcp/tools";
import * as Effect from "effect/Effect";

import { defineTool } from "./define.ts";

const anyObject = toToolInput(jsonRecordSchema)["~standard"];

/**
 * The model gets the schema of the server as it is. Clanki only checks that the input is an object,
 * and leaves the rest to the server: to check it here would run what the server wrote.
 */
const toInputSchema = (schema: Record<string, unknown>) => {
  const told = () => ({ ...schema, type: "object" });
  return { "~standard": { ...anyObject, jsonSchema: { input: told, output: told } } };
};

export const createConnectedTools = Effect.fnUntraced(function* (userId: string) {
  const tools = yield* listConnectedTools(userId);
  return tools.map(({ name, serverId, origin, description, inputSchema, needsApproval }) =>
    defineTool({
      name,
      description: description ?? `The tool ${origin.tool} of ${origin.server}.`,
      inputSchema: toInputSchema(inputSchema),
      needsApproval,
      origin,
      run: (input) => callTool({ id: serverId, userId }, origin.tool, input),
    }),
  );
});
