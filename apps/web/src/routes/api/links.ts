import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { createLinkSchema } from "@clanki/contracts/ontology/types";

export const Route = createFileRoute("/api/links")({
  server: {
    handlers: {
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
    },
  },
});
