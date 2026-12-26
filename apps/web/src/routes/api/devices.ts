import { createFileRoute } from "@tanstack/react-router";

import { requireSession } from "#/lib/api/authenticated.ts";
import { apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { listSessions } from "#/lib/auth/sessions.ts";
import type { Device } from "@clanki/contracts/api/devices";
import { getDb } from "@clanki/db";

export const Route = createFileRoute("/api/devices")({
  server: {
    handlers: {
      /** Everything that has access. */
      GET: ({ request }) =>
        runApiHandler(async () => {
          const current = await requireSession(request);
          const sessions = await listSessions(getDb());
          return apiSuccess(
            sessions.map(({ id, kind, device, createdAt, lastUsedAt }): Device => ({
              id,
              kind,
              device,
              createdAt,
              lastUsedAt,
              isCurrent: id === current.id,
            })),
          );
        }),
    },
  },
});
