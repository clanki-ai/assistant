import { defineRoute } from "#/api/route.ts";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { createLink, listLinks } from "@clanki/ontology/links";
import { createLinkSchema } from "@clanki/contracts/ontology/types";

export const linksRoute = defineRoute("/api/links", {
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      const links = await listLinks();
      return apiSuccess(links);
    }),
  POST: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      const body = await parseApiBody(request, createLinkSchema);
      const link = await createLink(body);
      return apiSuccess(link, 201);
    }),
});
