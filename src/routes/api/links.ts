import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError } from "#/lib/api/response.ts";
import { requireAuthMiddleware } from "#/lib/auth/middleware.ts";
import { createLink, listLinks } from "#/lib/ontology/links.ts";
import { createLinkSchema } from "#/lib/ontology/types.ts";

export const Route = createFileRoute("/api/links")({
  server: {
    middleware: [requireAuthMiddleware],
    handlers: {
      GET: async () => {
        try {
          const links = await listLinks();
          return apiSuccess(links);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const body = await request.json();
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
