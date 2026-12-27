import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { cancelSignIn, waitForSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInRoute = defineRoute(mcpSignInApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, (userId) =>
      Effect.map(waitForSignIn(userId), (server) => apiSuccess(server)),
    ),
  DELETE: ({ request }) =>
    runDesktopApiEffect(request, () => Effect.as(cancelSignIn, apiSuccess({ cancelled: true }))),
});
