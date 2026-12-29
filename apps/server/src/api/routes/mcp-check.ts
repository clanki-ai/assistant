import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpCheckApi } from "@clanki/contracts/api/endpoints";

import { checkServers } from "@clanki/mcp/servers";

export const mcpCheckRoute = defineRoute(mcpCheckApi, {
  POST: ({ userId }) => Effect.as(checkServers(userId), { checked: true }),
});
