import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { deviceApi } from "@clanki/contracts/api/endpoints";

import { deleteDeviceSession } from "#/lib/auth/sessions.ts";

export const deviceRoute = defineRoute(deviceApi, {
  DELETE: ({ params }) => Effect.as(deleteDeviceSession(params.id), null),
});
