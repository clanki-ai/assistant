import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerApi } from "@clanki/contracts/api/endpoints";

import { disconnectServer, renameServer } from "@clanki/mcp/servers";

export const mcpServerRoute = defineRoute(mcpServerApi, {
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const { name } = yield* readBody();
      return yield* renameServer(params.id, userId, name);
    }),
  DELETE: ({ userId, params }) => Effect.as(disconnectServer(params.id, userId), { deleted: true }),
});
