import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { linksApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listLinks } from "@clanki/ontology/links";

export const linksRoute = defineRoute(linksApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () => Effect.map(listLinks(), (links) => apiSuccess(links))),
});
