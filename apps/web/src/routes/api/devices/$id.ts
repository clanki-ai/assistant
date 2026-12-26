import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteBrowserSession } from "#/lib/auth/sessions.ts";
import { AppError } from "@clanki/contracts/errors";
import { getDb } from "@clanki/db";

export const Route = createFileRoute("/api/devices/$id")({
  server: {
    handlers: {
      /** Ends the access of a browser, and what it has open. */
      DELETE: ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          if (!(await deleteBrowserSession(getDb(), params.id))) {
            throw new AppError("This device has no access any more", "not_found", 404);
          }
          return apiSuccess(null);
        }),
    },
  },
});
