import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationSyncApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { syncIntegration } from "@clanki/integrations";

export const integrationSyncRoute = defineRoute(integrationSyncApi, {
  POST: ({ userId, params }) =>
    Effect.as(syncIntegration(params.id, userId), apiSuccess(null, 201)),
});
