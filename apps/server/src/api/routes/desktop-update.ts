import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { desktopUpdateApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runDesktopUpdate } from "#/lib/desktop-update.ts";

export const desktopUpdateRoute = defineRoute(desktopUpdateApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.map(runDesktopUpdate("check"), (state) => apiSuccess(state)),
    ),
  POST: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.map(runDesktopUpdate("install"), (state) => apiSuccess(state)),
    ),
});
