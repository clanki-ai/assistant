import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { timeZoneApi, timeZoneChoicesApi } from "@clanki/contracts/api/endpoints";
import { startIcloud } from "@clanki/integrations";

import { chooseTimeZone, listTimeZones, loadTimeZone } from "#/lib/time-zone.ts";

export const timeZoneRoute = defineRoute(timeZoneApi, {
  GET: () => loadTimeZone,
  PUT: ({ readBody }) =>
    Effect.gen(function* () {
      const { chosen } = yield* readBody();
      yield* chooseTimeZone(chosen);
      // Events of whole days begin at another moment now, so this reads them again at once.
      yield* startIcloud;
      return yield* loadTimeZone;
    }),
});

export const timeZoneChoicesRoute = defineRoute(timeZoneChoicesApi, {
  GET: () => Effect.sync(listTimeZones),
});
