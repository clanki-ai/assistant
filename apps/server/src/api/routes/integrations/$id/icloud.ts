import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationIcloudApi } from "@clanki/contracts/api/endpoints";

import { chooseIcloudPart, findIcloudParts, requireIntegration } from "@clanki/integrations";

export const integrationIcloudRoute = defineRoute(integrationIcloudApi, {
  GET: ({ userId, params }) =>
    Effect.gen(function* () {
      const { id } = params;
      yield* requireIntegration(id, userId);
      return yield* findIcloudParts(id);
    }),
  PATCH: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const { id } = params;
      yield* requireIntegration(id, userId);
      yield* chooseIcloudPart(id, yield* readBody());
      return yield* findIcloudParts(id);
    }),
});
