import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { timeZoneApi } from "@clanki/contracts/api/endpoints";
import { startIcloud } from "@clanki/integrations";

import { chooseTimeZone, loadTimeZone } from "#/lib/time-zone.ts";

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
