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

/** Here and not in the description of `create_automation`, of which Claude gets only the first part. */
const STEP_RESULT = {
  output: "The structured answer, or the JSON in its text",
  text: "The answer as text",
  changed: "Whether text differs from the last run that succeeded. Also true on the first run",
  previousText: "The text of that run when it changed, and null on the first run",
  toTellWhenSomethingChanged:
    'Clanki remembers the last text, so never make a table to remember or compare it. Make one automation with a schedule and 3 steps: this call_tool step, for example with the key "read"; a run_agent step with "when": { "path": "steps.read.changed", "op": "truthy" }, so that the AI runs only after a change; and send_notification with a when on its answer. Give run_agent steps.read.previousText and steps.read.text as context, and tell it what to compare and what to answer when previousText is null. Do the same when only a part matters, such as the first item of a list, or when something unimportant changes each time, such as "5 minutes ago": run_agent compares that part and ignores the rest.',
};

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
  return {
    ...found,
    server,
    description,
    inputSchema: input,
    outputSchema: output,
    stepResult: STEP_RESULT,
  };
});
