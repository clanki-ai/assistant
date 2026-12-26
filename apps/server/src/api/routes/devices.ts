import { defineRoute } from "#/api/route.ts";
import { devicesApi } from "@clanki/contracts/api/endpoints";

import { requireSession } from "#/lib/api/authenticated.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { listSessions } from "#/lib/auth/sessions.ts";
import type { Device } from "@clanki/contracts/api/devices";
import { getDb } from "@clanki/db";

export const devicesRoute = defineRoute(devicesApi, {
  /** Everything that has access. */
  GET: ({ request }) =>
    runApiHandler(async () => {
      const current = await requireSession(request);
      const sessions = await listSessions(getDb());
      return apiSuccess(
        sessions.map(({ id, kind, device, createdAt, lastUsedAt }): Device => ({
          id,
          kind,
          device: kind === "app" && device ? `Clanki app on ${device}` : device,
          createdAt,
          lastUsedAt,
          isCurrent: id === current.id,
        })),
      );
    }),
});
