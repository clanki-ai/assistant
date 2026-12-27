import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect, runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { cancelSignIn, completeOnPhone, waitForSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInRoute = defineRoute(mcpSignInApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, (userId) =>
      Effect.map(waitForSignIn(userId), (server) => apiSuccess(server)),
    ),
  /** Finds no sign-in when another session began it. */
  POST: ({ request, readBody }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.gen(function* () {
        return apiSuccess(yield* completeOnPhone(userId, yield* readBody(), session.id));
      }),
    ),
  DELETE: ({ request }) =>
    runDesktopApiEffect(request, () => Effect.as(cancelSignIn, apiSuccess({ cancelled: true }))),
});
