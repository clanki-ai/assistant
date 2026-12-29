import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { changesApi } from "@clanki/contracts/api/endpoints";
import { followChanges } from "@clanki/db/changes";

import { streamEvents } from "#/lib/api/event-stream.ts";
import { whileSessionLasts } from "#/lib/auth/sessions.ts";
import { followSpaceChanges } from "#/lib/spaces/changes.ts";

export const changesRoute = defineRoute(changesApi, {
  GET: ({ reach, session: { id: sessionId } }) =>
    Effect.sync(() =>
      streamEvents("changes", (send) =>
        whileSessionLasts(
          sessionId,
          reach === "everything" ? followChanges(send) : followSpaceChanges(reach, send),
        ),
      ),
    ),
});
