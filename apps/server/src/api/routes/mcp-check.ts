import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpCheckApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { checkServers } from "@clanki/mcp/servers";

export const mcpCheckRoute = defineRoute(mcpCheckApi, {
  POST: ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(checkServers(userId), apiSuccess({ checked: true })),
    ),
});
