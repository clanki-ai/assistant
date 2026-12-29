import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationCalendarsApi } from "@clanki/contracts/api/endpoints";

import { chooseCalendar, listIcloudCalendars, requireIntegration } from "@clanki/integrations";

export const integrationCalendarsRoute = defineRoute(integrationCalendarsApi, {
  GET: ({ userId, params }) =>
    Effect.gen(function* () {
      const { id } = params;
      yield* requireIntegration(id, userId);
      return yield* listIcloudCalendars(id);
    }),
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const { id } = params;
      yield* requireIntegration(id, userId);
      yield* chooseCalendar(id, yield* readBody());
      return yield* listIcloudCalendars(id);
    }),
});
