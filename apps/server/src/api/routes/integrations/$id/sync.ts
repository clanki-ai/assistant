import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationSyncApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { syncIcloud } from "@clanki/integrations/icloud/icloud-sync";
import { requireIntegration } from "@clanki/integrations/integrations";
import { syncMailboxNow } from "@clanki/integrations/mail/mail-sync";

export const integrationSyncRoute = defineRoute(integrationSyncApi, {
  POST: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        const { type } = yield* requireIntegration(id, userId);
        yield* type === "gmail" ? syncMailboxNow(id) : syncIcloud(id);
        return apiSuccess(null, 201);
      }),
    ),
});
