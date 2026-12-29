import { defineRoute } from "#/api/route.ts";
import { integrationApi } from "@clanki/contracts/api/endpoints";

import { disconnectIntegration } from "@clanki/integrations";

export const integrationRoute = defineRoute(integrationApi, {
  DELETE: ({ userId, params }) => disconnectIntegration(params.id, userId),
});
