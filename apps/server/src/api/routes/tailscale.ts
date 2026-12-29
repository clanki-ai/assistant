import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { tailscaleApi } from "@clanki/contracts/api/endpoints";

import { runTailscale } from "#/lib/auth/tailscale.ts";

const MAX_BODY_BYTES = 1_024;

export const tailscaleRoute = defineRoute(tailscaleApi, {
  GET: () => runTailscale("check"),
  PUT: ({ readBody }) =>
    Effect.gen(function* () {
      const { isOn } = yield* readBody(MAX_BODY_BYTES);
      return yield* runTailscale(isOn ? "on" : "off");
    }),
});
