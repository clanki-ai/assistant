import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceMembersApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { addMember } from "#/lib/spaces/members.ts";
import { requireSpace } from "#/lib/spaces/spaces.ts";

export const spaceMembersRoute = defineRoute(spaceMembersApi, {
  POST: ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { name } = yield* readBody();
        yield* requireSpace(params.id);
        return apiSuccess(yield* addMember(params.id, name), 201);
      }),
    ),
});
