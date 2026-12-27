import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listApps } from "#/lib/apps.ts";

export const appsRoute = defineRoute(appsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () => Effect.map(listApps, (apps) => apiSuccess(apps))),
});
