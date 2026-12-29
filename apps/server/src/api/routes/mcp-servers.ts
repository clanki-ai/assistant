import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServersApi } from "@clanki/contracts/api/endpoints";

import { listServers } from "@clanki/mcp/servers";
import { addServer } from "@clanki/mcp/sign-in";
import { getPhone } from "#/lib/mcp.ts";

export const mcpServersRoute = defineRoute(mcpServersApi, {
  GET: ({ userId }) => listServers(userId),
  POST: ({ userId, session, readBody }) =>
    Effect.gen(function* () {
      const wanted = yield* readBody();
      return yield* addServer(userId, wanted, getPhone(session));
    }),
});
