import { createFileRoute } from "@tanstack/react-router";

import { requireApiSession } from "#/lib/api/auth.ts";
import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { createLinkSchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/links")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const links = await listLinks();
          return apiSuccess(links);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const body = await parseJsonBody(request);
          const parsed = createLinkSchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const link = await createLink(parsed.data);
          return apiSuccess(link, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
