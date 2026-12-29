import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { connectApi } from "@clanki/contracts/api/endpoints";

import { getConnectState, switchConnect } from "#/lib/connect/service.ts";

const MAX_BODY_BYTES = 1_024;

export const connectRoute = defineRoute(connectApi, {
  GET: () => getConnectState,
  PUT: ({ readBody }) =>
    Effect.gen(function* () {
      const { isOn } = yield* readBody(MAX_BODY_BYTES);
      return yield* switchConnect(isOn);
    }),
});
