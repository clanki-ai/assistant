import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appApi } from "@clanki/contracts/api/endpoints";

import { runSpaceApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { readAppInReach } from "#/lib/spaces/apps.ts";

export const appRoute = defineRoute(appApi, {
  GET: async ({ request, params }) =>
    runSpaceApiEffect(request, (reach) =>
      Effect.map(readAppInReach(params.slug, reach), (app) => apiSuccess(app)),
    ),
});
