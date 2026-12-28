import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appsApi } from "@clanki/contracts/api/endpoints";

import { runSpaceApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listAppsInReach } from "#/lib/spaces/apps.ts";

export const appsRoute = defineRoute(appsApi, {
  GET: async ({ request }) =>
    runSpaceApiEffect(request, (reach) =>
      Effect.map(listAppsInReach(reach), (apps) => apiSuccess(apps)),
    ),
});
