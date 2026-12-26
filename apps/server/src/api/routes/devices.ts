import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { devicesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listSessions } from "#/lib/auth/sessions.ts";
import type { Device } from "@clanki/contracts/api/devices";

export const devicesRoute = defineRoute(devicesApi, {
  /** Everything that has access. */
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, (_userId, current) =>
      Effect.map(listSessions, (sessions) =>
        apiSuccess(
          sessions.map(({ id, kind, device, createdAt, lastUsedAt }): Device => ({
            id,
            kind,
            device: kind === "app" && device ? `Clanki app on ${device}` : device,
            createdAt,
            lastUsedAt,
            isCurrent: id === current.id,
          })),
        ),
      ),
    ),
});
