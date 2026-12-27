import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerSignInApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { signInAgain } from "@clanki/mcp/sign-in";

export const mcpServerSignInRoute = defineRoute(mcpServerSignInApi, {
  POST: ({ request, params }) =>
    runDesktopApiEffect(request, (userId) =>
      Effect.map(signInAgain(params.id, userId), (step) => apiSuccess(step)),
    ),
});
