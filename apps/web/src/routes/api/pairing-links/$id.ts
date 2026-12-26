import { createFileRoute } from "@tanstack/react-router";

import { runDesktopApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteLink } from "#/lib/auth/links.ts";
import { getDb } from "@clanki/db";

export const Route = createFileRoute("/api/pairing-links/$id")({
  server: {
    handlers: {
      /** For when the link is no longer on screen. It may have been used already. */
      DELETE: ({ request, params }) =>
        runDesktopApiHandler(request, async () => {
          await deleteLink(getDb(), params.id);
          return apiSuccess(null);
        }),
    },
  },
});
