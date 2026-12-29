import { defineRoute } from "#/api/route.ts";
import { appApi } from "@clanki/contracts/api/endpoints";

import { readAppInReach } from "#/lib/spaces/apps.ts";

export const appRoute = defineRoute(appApi, {
  GET: ({ reach, params }) => readAppInReach(params.slug, reach),
});
