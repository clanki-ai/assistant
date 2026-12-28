import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getPhone } from "#/lib/mcp.ts";
import { cancelSignIn, completeOnPhone, waitForSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInRoute = defineRoute(mcpSignInApi, {
  GET: ({ request }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.map(waitForSignIn(userId, getPhone(session)), (server) => apiSuccess(server)),
    ),
  /** Finds no sign-in when another session began it. */
  POST: ({ request, readBody }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.gen(function* () {
        return apiSuccess(yield* completeOnPhone(userId, yield* readBody(), session.id));
      }),
    ),
  DELETE: ({ request }) =>
    runAppApiEffect(request, (_userId, session) =>
      Effect.as(cancelSignIn(getPhone(session)), apiSuccess({ cancelled: true })),
    ),
});
