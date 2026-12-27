import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { deviceApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { deleteDeviceSession } from "#/lib/auth/sessions.ts";

export const deviceRoute = defineRoute(deviceApi, {
  DELETE: ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.as(deleteDeviceSession(params.id), apiSuccess(null)),
    ),
});
