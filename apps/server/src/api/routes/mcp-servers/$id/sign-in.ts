import { defineRoute } from "#/api/route.ts";
import { mcpServerSignInApi } from "@clanki/contracts/api/endpoints";

import { getSignInPlace } from "#/lib/mcp.ts";
import { signInAgain } from "@clanki/mcp/sign-in";

export const mcpServerSignInRoute = defineRoute(mcpServerSignInApi, {
  POST: ({ request, userId, session, params }) =>
    signInAgain(params.id, userId, getSignInPlace(request, session)),
});
