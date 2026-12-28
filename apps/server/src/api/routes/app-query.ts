import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appQueryApi } from "@clanki/contracts/api/endpoints";

import { runSpaceApiEffect, whileSenderWaits } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { AppError } from "@clanki/contracts/errors";
import { runEntityQuery } from "@clanki/ontology/entity-query";

const MAX_BODY_BYTES = 200_000;

/** The reason can name a table or column that the guest does not know of. */
class NotReadable extends AppError {
  readonly _tag = "NotReadable";

  constructor() {
    super("This app could not read its data", "query_failed", 400);
  }
}

export const appQueryRoute = defineRoute(appQueryApi, {
  POST: async ({ request, readBody }) =>
    runSpaceApiEffect(request, (reach) =>
      Effect.gen(function* () {
        const input = yield* readBody(MAX_BODY_BYTES);
        // Few can run at once, so one that a page has stopped must not keep its place.
        const asking = whileSenderWaits(request, runEntityQuery(input, reach));
        return apiSuccess(
          yield* reach === "everything"
            ? asking
            : Effect.catchTag(asking, "QueryFailed", () => Effect.fail(new NotReadable())),
        );
      }),
    ),
});
