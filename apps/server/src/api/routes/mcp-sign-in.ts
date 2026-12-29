import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInApi } from "@clanki/contracts/api/endpoints";

import { getOtherDevice } from "#/lib/mcp.ts";
import { cancelSignIn, completeFromDevice, waitForSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInRoute = defineRoute(mcpSignInApi, {
  GET: ({ userId, session }) => waitForSignIn(userId, getOtherDevice(session)),
  /** Finds no sign-in when another session began it. */
  POST: ({ userId, session, readBody }) =>
    Effect.gen(function* () {
      return yield* completeFromDevice(userId, yield* readBody(), session.id);
    }),
  DELETE: ({ session }) => Effect.as(cancelSignIn(getOtherDevice(session)), { cancelled: true }),
});
