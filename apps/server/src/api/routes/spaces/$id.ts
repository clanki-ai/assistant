import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteSpace, listSpaces, renameSpace } from "#/lib/spaces/spaces.ts";

export const spaceRoute = defineRoute(spaceApi, {
  PATCH: ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { name } = yield* readBody();
        yield* renameSpace(params.id, name);
        return apiSuccess(yield* listSpaces);
      }),
    ),
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* deleteSpace(params.id);
        return apiSuccess(yield* listSpaces);
      }),
    ),
});
