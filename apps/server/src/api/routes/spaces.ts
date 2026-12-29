import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spacesApi } from "@clanki/contracts/api/endpoints";

import { apiSuccess } from "#/lib/api/response.ts";
import { createSpace, listSpaces } from "#/lib/spaces/spaces.ts";

export const spacesRoute = defineRoute(spacesApi, {
  GET: () => listSpaces,
  POST: ({ readBody }) =>
    Effect.gen(function* () {
      const { name } = yield* readBody();
      return apiSuccess(yield* createSpace(name), 201);
    }),
});
