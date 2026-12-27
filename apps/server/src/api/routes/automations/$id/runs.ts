import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationRunsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { requireAutomation } from "@clanki/engine/automations/registry";
import { listAutomationRuns } from "@clanki/engine/automations/runs";

export const automationRunsRoute = defineRoute(automationRunsApi, {
  GET: async ({ request, params, readQuery }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "automation id");
        const options = yield* readQuery();
        yield* requireAutomation(id, userId);
        return apiSuccess(yield* listAutomationRuns(id, options));
      }),
    ),
});
