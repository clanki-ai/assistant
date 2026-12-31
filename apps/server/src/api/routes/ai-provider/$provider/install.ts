import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { installApi } from "@clanki/contracts/api/endpoints";

import { cancelInstall, startInstall, waitForInstall } from "#/lib/ai/install.ts";
import { requireProviderName } from "#/lib/ai/service.ts";

export const installRoute = defineRoute(installApi, {
  POST: ({ params }) =>
    Effect.gen(function* () {
      yield* startInstall(yield* requireProviderName(params.provider));
      return { started: true };
    }),
  GET: ({ params }) =>
    Effect.gen(function* () {
      yield* waitForInstall(yield* requireProviderName(params.provider));
      return { installed: true };
    }),
  DELETE: ({ params }) =>
    Effect.gen(function* () {
      yield* cancelInstall(yield* requireProviderName(params.provider));
      return { cancelled: true };
    }),
});
