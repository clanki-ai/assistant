import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationSyncApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireIntegration } from "@clanki/integrations/integrations";
import { syncMailboxNow } from "@clanki/integrations/mail/mail-sync";
import { requireSyncRun } from "@clanki/integrations/sync-runs";

export const integrationSyncRoute = defineRoute(integrationSyncApi, {
  POST: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        yield* requireIntegration(id, userId);
        const runId = yield* syncMailboxNow(id);
        return apiSuccess(yield* requireSyncRun(runId), 201);
      }),
    ),
});
