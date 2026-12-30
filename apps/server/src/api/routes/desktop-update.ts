import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { desktopUpdateApi, lookForUpdateApi } from "@clanki/contracts/api/endpoints";

import { lookForUpdate, runDesktopUpdate, switchAutomaticUpdates } from "#/lib/desktop-update.ts";

const MAX_BODY_BYTES = 1_024;

export const desktopUpdateRoute = defineRoute(desktopUpdateApi, {
  GET: () => runDesktopUpdate("check"),
  POST: () => runDesktopUpdate("install"),
  PUT: ({ readBody }) =>
    Effect.gen(function* () {
      const { isAutomatic } = yield* readBody(MAX_BODY_BYTES);
      return yield* switchAutomaticUpdates(isAutomatic);
    }),
});

export const lookForUpdateRoute = defineRoute(lookForUpdateApi, { POST: () => lookForUpdate });
