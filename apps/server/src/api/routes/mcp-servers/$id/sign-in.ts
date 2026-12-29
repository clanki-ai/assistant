import { defineRoute } from "#/api/route.ts";
import { mcpServerSignInApi } from "@clanki/contracts/api/endpoints";

import { getPhone } from "#/lib/mcp.ts";
import { signInAgain } from "@clanki/mcp/sign-in";

export const mcpServerSignInRoute = defineRoute(mcpServerSignInApi, {
  POST: ({ userId, session, params }) => signInAgain(params.id, userId, getPhone(session)),
});
