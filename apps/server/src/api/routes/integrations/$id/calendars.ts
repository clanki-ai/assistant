import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationCalendarsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { chooseCalendar, listIcloudCalendars } from "@clanki/integrations/icloud/icloud-sync";
import { requireIntegration } from "@clanki/integrations/integrations";

export const integrationCalendarsRoute = defineRoute(integrationCalendarsApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        yield* requireIntegration(id, userId);
        return apiSuccess(yield* listIcloudCalendars(id));
      }),
    ),
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requirePositiveIntParam(params.id, "integration id");
        yield* requireIntegration(id, userId);
        yield* chooseCalendar(id, yield* readBody());
        return apiSuccess(yield* listIcloudCalendars(id));
      }),
    ),
});
