import { createFileRoute } from "@tanstack/react-router";

import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { createLinkSchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/links")({
  server: {
    handlers: {
      GET: async () =>
        runApiHandler(async () => {
          const links = await listLinks();
          return apiSuccess(links);
        }),
      POST: async ({ request }) =>
        runApiHandler(async () => {
          const body = await parseApiBody(request, createLinkSchema);
          const link = await createLink(body);
          return apiSuccess(link, 201);
        }),
    },
  },
});
