import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";

import { createMessagePage } from "#/lib/error-page.ts";
import { completeSignIn } from "@clanki/mcp/sign-in";

export const mcpSignInCallbackRoute = defineRoute(mcpSignInCallbackApi, {
  GET: ({ readQuery }) =>
    Effect.gen(function* () {
      yield* completeSignIn(yield* readQuery(), null);
      return createMessagePage("Connected", "You can close this page and go back to Clanki.", 200);
    }).pipe(
      Effect.catch(({ message, status }) =>
        Effect.succeed(createMessagePage("Clanki is not connected", message, status)),
      ),
    ),
});
