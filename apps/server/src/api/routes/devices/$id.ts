import { defineRoute } from "#/api/route.ts";
import { deviceApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteDeviceSession } from "#/lib/auth/sessions.ts";
import { AppError } from "@clanki/contracts/errors";
import { getDb } from "@clanki/db";

export const deviceRoute = defineRoute(deviceApi, {
  /** Ends the access of a browser or phone app, and what it has open. */
  DELETE: ({ request, params }) =>
    runAuthenticatedApiHandler(request, async () => {
      if (!(await deleteDeviceSession(getDb(), params.id))) {
        throw new AppError("This device has no access any more", "not_found", 404);
      }
      return apiSuccess(null);
    }),
});
