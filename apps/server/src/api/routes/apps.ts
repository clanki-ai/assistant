import { defineRoute } from "#/api/route.ts";
import { appsApi } from "@clanki/contracts/api/endpoints";

import { listAppsInReach } from "#/lib/spaces/apps.ts";

export const appsRoute = defineRoute(appsApi, {
  GET: ({ reach }) => listAppsInReach(reach),
});
