import { BROWSER_SERVICE } from "@clanki/contracts/integrations/browser";
import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import { ConnectedTools, type ToolCall, type ToolName } from "@clanki/engine/automations";
import { NonRetryableJobError } from "@clanki/engine/jobs";
import { McpToolNotFound } from "@clanki/mcp/errors";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { browserTools } from "./browser.ts";
import { createIcloudTools, icloudTools } from "./icloud.ts";
import { createMcpTools, mcpTools } from "./mcp.ts";
import type { SourceServices, ToolSource } from "./source.ts";

/** The only place that decides who a tool belongs to. */
function getSource(serverId: string): ToolSource {
  switch (serverId) {
    case BROWSER_SERVICE.id:
      return browserTools;
    case ICLOUD_SERVICE.id:
      return icloudTools;
    default:
      return mcpTools;
  }
}

const describe = (userId: string, name: ToolName) =>
  getSource(name.serverId).describe(userId, name);

const call = (toolCall: ToolCall) => {
  const source = getSource(toolCall.serverId);
  return source
    .call(toolCall)
    .pipe(
      Effect.mapError((error) =>
        source.canCallAgain(error)
          ? error
          : new NonRetryableJobError(error.message, { cause: error }),
      ),
    );
};

/** For automations, whose calls the owner approved with the whole automation. */
export const connectedToolsLayer = Layer.effect(
  ConnectedTools,
  Effect.map(Effect.context<SourceServices>(), (services) => ({
    describe: (userId, name) => Effect.provideContext(describe(userId, name), services),
    call: (toolCall) => Effect.provideContext(call(toolCall), services),
  })),
);

/** For the AI, which may use them only through its gate. */
export const createConnectedTools = Effect.fnUntraced(function* (userId: string) {
  return [...(yield* createMcpTools(userId)), ...(yield* createIcloudTools(userId))];
});

/** What an automation needs to use the tool that the AI sees under this name. */
export const describeConnectedTool = Effect.fnUntraced(function* (userId: string, name: string) {
  const found =
    (yield* browserTools.findByName(userId, name)) ??
    (yield* icloudTools.findByName(userId, name)) ??
    (yield* mcpTools.findByName(userId, name));
  const described = found && (yield* describe(userId, found));
  if (!described) {
    return yield* Effect.fail(new McpToolNotFound());
  }
  const { server, description, input, output } = described;
  return { ...found, server, description, inputSchema: input, outputSchema: output };
});
