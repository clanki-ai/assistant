import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceMemberApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { removeMember } from "#/lib/spaces/members.ts";
import { listSpaces } from "#/lib/spaces/spaces.ts";

export const spaceMemberRoute = defineRoute(spaceMemberApi, {
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* removeMember({ spaceId: params.id, memberId: params.memberId });
        return apiSuccess(yield* listSpaces);
      }),
    ),
});
