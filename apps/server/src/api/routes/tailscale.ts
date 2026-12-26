import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { tailscaleApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runTailscale } from "#/lib/auth/tailscale.ts";
import { attempt } from "@clanki/contracts/effect";

const MAX_BODY_BYTES = 1_024;

export const tailscaleRoute = defineRoute(tailscaleApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.map(runTailscale("check"), (state) => apiSuccess(state)),
    ),
  PUT: ({ request, readBody }) =>
    runDesktopApiEffect(request, () =>
      Effect.gen(function* () {
        const { isOn } = yield* attempt(() => readBody(MAX_BODY_BYTES));
        return apiSuccess(yield* runTailscale(isOn ? "on" : "off"));
      }),
    ),
});
