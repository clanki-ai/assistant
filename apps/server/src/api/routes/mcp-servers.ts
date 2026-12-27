import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServersApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect, runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listServers } from "@clanki/mcp/servers";
import { addServer } from "@clanki/mcp/sign-in";
import { AppError } from "@clanki/contracts/errors";
import { getPhone } from "#/lib/mcp.ts";

class TypedAddressOnPhone extends AppError {
  readonly _tag = "TypedAddressOnPhone";

  constructor() {
    super("Only the desktop app can connect a server by its address", "forbidden", 403);
  }
}

export const mcpServersRoute = defineRoute(mcpServersApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listServers(userId), (servers) => apiSuccess(servers)),
    ),
  /** A phone cannot choose the address, because this computer then calls it. */
  POST: ({ request, readBody }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.gen(function* () {
        const wanted = yield* readBody();
        const phone = getPhone(session);
        if (phone !== null && "url" in wanted) {
          return yield* Effect.fail(new TypedAddressOnPhone());
        }
        return apiSuccess(yield* addServer(userId, wanted, phone));
      }),
    ),
});
