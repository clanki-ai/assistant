import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServersApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect, runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listServers } from "@clanki/mcp/servers";
import { addServer } from "@clanki/mcp/sign-in";

export const mcpServersRoute = defineRoute(mcpServersApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listServers(userId), (servers) => apiSuccess(servers)),
    ),
  /** The browser returns to this computer, so only the desktop app can start a sign-in. */
  POST: ({ request, readBody }) =>
    runDesktopApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { url } = yield* readBody();
        return apiSuccess(yield* addServer(userId, url));
      }),
    ),
});
