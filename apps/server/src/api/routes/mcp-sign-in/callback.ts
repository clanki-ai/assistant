/* oxlint-disable clanki/api-route-requires-session -- a browser without one comes back here, so `auth-policy.ts` lets it through */
import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";

import { runApiEffect } from "#/lib/api/effect.ts";
import { createMessagePage } from "#/lib/error-page.ts";
import { completeSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInCallbackRoute = defineRoute(mcpSignInCallbackApi, {
  GET: ({ readQuery }) =>
    runApiEffect(
      Effect.gen(function* () {
        const { state, code } = yield* readQuery();
        yield* completeSignIn(state, code);
        return createMessagePage(
          "Connected",
          "You can close this page and go back to Clanki.",
          200,
        );
      }).pipe(
        Effect.catch(({ message, status }) =>
          Effect.succeed(createMessagePage("Clanki is not connected", message, status)),
        ),
      ),
    ),
});
