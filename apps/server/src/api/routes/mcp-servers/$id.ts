import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { disconnectServer, renameServer } from "@clanki/mcp/servers";

export const mcpServerRoute = defineRoute(mcpServerApi, {
  PATCH: ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const { name } = yield* readBody();
        return apiSuccess(yield* renameServer(params.id, userId, name));
      }),
    ),
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.as(disconnectServer(params.id, userId), apiSuccess({ deleted: true })),
    ),
});
