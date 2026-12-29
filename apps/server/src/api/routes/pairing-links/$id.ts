import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { pairingLinkApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteLink } from "#/lib/auth/links.ts";

export const pairingLinkRoute = defineRoute(pairingLinkApi, {
  DELETE: ({ request, params }) =>
    runAppApiEffect(request, () => Effect.as(deleteLink(params.id), apiSuccess(null))),
});
