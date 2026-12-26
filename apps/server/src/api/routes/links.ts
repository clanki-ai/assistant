import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { linksApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createLink, listLinks } from "@clanki/ontology/links";

export const linksRoute = defineRoute(linksApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () => Effect.map(listLinks(), (links) => apiSuccess(links))),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const body = yield* readBody();
        return apiSuccess(yield* createLink(body), 201);
      }),
    ),
});
