import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { appApi } from "@clanki/contracts/api/endpoints";
import { prepareToQuery } from "@clanki/db/entity-queries";

import { readAppInReach } from "#/lib/spaces/apps.ts";

export const appRoute = defineRoute(appApi, {
  // The page of the app asks for its data as soon as it is shown.
  GET: ({ reach, params }) => Effect.tap(readAppInReach(params.slug, reach), prepareToQuery),
});
