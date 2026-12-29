import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { devicesApi } from "@clanki/contracts/api/endpoints";

import { listSessions } from "#/lib/auth/sessions.ts";
import type { Device } from "@clanki/contracts/api/devices";

export const devicesRoute = defineRoute(devicesApi, {
  GET: ({ session: current }) =>
    Effect.map(listSessions, (sessions) =>
      sessions.map(({ id, kind, device, createdAt, lastUsedAt }): Device => ({
        id,
        kind,
        device: kind === "app" && device ? `Clanki app on ${device}` : device,
        createdAt,
        lastUsedAt,
        isCurrent: id === current.id,
      })),
    ),
});
