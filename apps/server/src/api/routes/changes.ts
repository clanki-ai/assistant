import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { changesApi } from "@clanki/contracts/api/endpoints";
import { followChanges } from "@clanki/db/changes";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { streamEvents } from "#/lib/api/event-stream.ts";
import { whileSessionLasts } from "#/lib/auth/sessions.ts";

export const changesRoute = defineRoute(changesApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (_userId, { id: sessionId }) =>
      Effect.sync(() =>
        streamEvents("changes", (send) => whileSessionLasts(sessionId, followChanges(send))),
      ),
    ),
});
