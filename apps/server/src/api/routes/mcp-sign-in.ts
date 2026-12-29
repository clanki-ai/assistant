import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInApi } from "@clanki/contracts/api/endpoints";

import { getPhone } from "#/lib/mcp.ts";
import { cancelSignIn, completeOnPhone, waitForSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInRoute = defineRoute(mcpSignInApi, {
  GET: ({ userId, session }) => waitForSignIn(userId, getPhone(session)),
  /** Finds no sign-in when another session began it. */
  POST: ({ userId, session, readBody }) =>
    Effect.gen(function* () {
      return yield* completeOnPhone(userId, yield* readBody(), session.id);
    }),
  DELETE: ({ session }) => Effect.as(cancelSignIn(getPhone(session)), { cancelled: true }),
});
