import { defineRoute } from "#/api/route.ts";
import { linksApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";
import { createLink, listLinks } from "@clanki/ontology/links";

export const linksRoute = defineRoute(linksApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      const links = await runEffect(listLinks());
      return apiSuccess(links);
    }),
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const body = await readBody();
      const link = await runEffect(createLink(body));
      return apiSuccess(link, 201);
    }),
});
