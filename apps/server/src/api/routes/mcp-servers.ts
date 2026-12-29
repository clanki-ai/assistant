import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServersApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect, runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listServers } from "@clanki/mcp/servers";
import { addServer } from "@clanki/mcp/sign-in";
import { getPhone } from "#/lib/mcp.ts";

export const mcpServersRoute = defineRoute(mcpServersApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listServers(userId), (servers) => apiSuccess(servers)),
    ),
  POST: ({ request, readBody }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.gen(function* () {
        const wanted = yield* readBody();
        return apiSuccess(yield* addServer(userId, wanted, getPhone(session)));
      }),
    ),
});
