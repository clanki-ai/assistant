import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { inviteNeedApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { findInviteNeed } from "#/lib/spaces/members.ts";

export const inviteNeedRoute = defineRoute(inviteNeedApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(findInviteNeed, (need) => apiSuccess(need)),
    ),
});
