import { ICLOUD_PREFIX, ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import {
  callIcloudTool,
  canCallIcloudToolAgain,
  describeIcloudTool,
  findIcloudTools,
} from "@clanki/integrations";
import * as Effect from "effect/Effect";

import { definePlannedTool } from "#/lib/agent-tools/define.ts";

import type { ToolSource } from "./source.ts";

const { id: serverId, name: server, host } = ICLOUD_SERVICE;

const identify = (tool: string) => ({
  name: `${ICLOUD_PREFIX}__${tool}`,
  origin: { server, host, tool },
});

export const createIcloudTools = Effect.fnUntraced(function* (userId: string) {
  const tools = yield* findIcloudTools(userId);
  if (!tools) {
    return [];
  }
  return [
    definePlannedTool({ ...identify("add_event"), ...tools.add_event }),
    definePlannedTool({ ...identify("change_event"), ...tools.change_event }),
    definePlannedTool({ ...identify("delete_event"), ...tools.delete_event }),
  ];
});

export const icloudTools: ToolSource = {
  findByName: (_userId, name) => {
    const [prefix, tool = ""] = name.split("__");
    return Effect.succeed(prefix === ICLOUD_PREFIX ? { serverId, tool } : null);
  },
  describe: (userId, { tool }) =>
    Effect.map(
      describeIcloudTool(userId, tool),
      (described) => described && { server, ...described },
    ),
  call: callIcloudTool,
  canCallAgain: canCallIcloudToolAgain,
};
