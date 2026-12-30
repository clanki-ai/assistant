import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { pairingLinkApi } from "@clanki/contracts/api/endpoints";

import { deleteLink } from "#/lib/auth/index.ts";

export const pairingLinkRoute = defineRoute(pairingLinkApi, {
  DELETE: ({ params }) => Effect.as(deleteLink(params.id), null),
});
