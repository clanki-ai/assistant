import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerToolsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { setToolApproval } from "@clanki/mcp/servers";

export const mcpServerToolsRoute = defineRoute(mcpServerToolsApi, {
  PATCH: ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        return apiSuccess(yield* setToolApproval(params.id, userId, yield* readBody()));
      }),
    ),
});
