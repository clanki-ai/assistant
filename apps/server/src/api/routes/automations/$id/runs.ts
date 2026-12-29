import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationRunsApi } from "@clanki/contracts/api/endpoints";

import { requireAutomation } from "@clanki/engine/automations/registry";
import { listAutomationRuns } from "@clanki/engine/automations/runs";

export const automationRunsRoute = defineRoute(automationRunsApi, {
  GET: ({ userId, params, readQuery }) =>
    Effect.gen(function* () {
      const options = yield* readQuery();
      yield* requireAutomation(params.id, userId);
      return yield* listAutomationRuns(params.id, options);
    }),
});
