import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { connectApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getConnectState, switchConnect } from "#/lib/connect/service.ts";

const MAX_BODY_BYTES = 1_024;

export const connectRoute = defineRoute(connectApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, () => Effect.map(getConnectState, (state) => apiSuccess(state))),
  PUT: ({ request, readBody }) =>
    runDesktopApiEffect(request, () =>
      Effect.gen(function* () {
        const { isOn } = yield* readBody(MAX_BODY_BYTES);
        return apiSuccess(yield* switchConnect(isOn));
      }),
    ),
});
