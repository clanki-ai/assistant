import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerToolsApi } from "@clanki/contracts/api/endpoints";

import { setToolApproval } from "@clanki/mcp/servers";

export const mcpServerToolsRoute = defineRoute(mcpServerToolsApi, {
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      return yield* setToolApproval(params.id, userId, yield* readBody());
    }),
});
