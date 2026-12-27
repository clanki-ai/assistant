import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { rowChangesApi } from "@clanki/contracts/api/endpoints";
import { followRowChanges } from "@clanki/ontology/changes";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { streamEvents } from "#/lib/api/event-stream.ts";
import { whileSessionLasts } from "#/lib/auth/sessions.ts";

export const rowChangesRoute = defineRoute(rowChangesApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (_userId, { id: sessionId }) =>
      Effect.sync(() =>
        streamEvents("row_changes", (send) => whileSessionLasts(sessionId, followRowChanges(send))),
      ),
    ),
});
