import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { readApp } from "#/lib/apps.ts";

export const appRoute = defineRoute(appApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(readApp(params.slug), (app) => apiSuccess(app)),
    ),
});
