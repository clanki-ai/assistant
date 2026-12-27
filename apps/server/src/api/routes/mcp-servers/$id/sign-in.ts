import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpServerSignInApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getPhone } from "#/lib/mcp.ts";
import { signInAgain } from "@clanki/mcp/sign-in";

export const mcpServerSignInRoute = defineRoute(mcpServerSignInApi, {
  POST: ({ request, params }) =>
    runAppApiEffect(request, (userId, session) =>
      Effect.map(signInAgain(params.id, userId, getPhone(session)), (step) => apiSuccess(step)),
    ),
});
