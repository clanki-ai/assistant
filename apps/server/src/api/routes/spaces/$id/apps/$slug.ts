import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceAppApi } from "@clanki/contracts/api/endpoints";

import { listSpaces, shareApp, unshareApp } from "#/lib/spaces/spaces.ts";

export const spaceAppRoute = defineRoute(spaceAppApi, {
  PUT: ({ params }) =>
    Effect.gen(function* () {
      yield* shareApp(params.id, params.slug);
      return yield* listSpaces;
    }),
  DELETE: ({ params }) =>
    Effect.gen(function* () {
      yield* unshareApp(params.id, params.slug);
      return yield* listSpaces;
    }),
});
