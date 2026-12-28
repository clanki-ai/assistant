import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { spaceInviteApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { inviteAgain } from "#/lib/spaces/members.ts";

export const spaceInviteRoute = defineRoute(spaceInviteApi, {
  POST: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(inviteAgain({ spaceId: params.id, memberId: params.memberId }), (invite) =>
        apiSuccess(invite, 201),
      ),
    ),
});
