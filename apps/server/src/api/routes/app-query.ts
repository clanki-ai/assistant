import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appQueryApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runAppQuery } from "@clanki/ontology/app-query";

const MAX_BODY_BYTES = 200_000;

export const appQueryRoute = defineRoute(appQueryApi, {
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(Effect.flatMap(readBody(MAX_BODY_BYTES), runAppQuery), (answer) =>
        apiSuccess(answer),
      ),
    ),
});
