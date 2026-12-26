import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { listIntegrations, requireIntegration } from "#/lib/integrations/integrations.ts";
import { connectMailboxSchema } from "#/lib/integrations/mail/types.ts";
import { getMail } from "#/lib/mail.ts";

const MAX_BODY_BYTES = 10_000;

export const Route = createFileRoute("/api/integrations")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) =>
          apiSuccess(await listIntegrations(userId)),
        ),
      POST: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const input = await parseApiBody(
            request,
            connectMailboxSchema,
            undefined,
            MAX_BODY_BYTES,
          );
          const id = await getMail().connect(userId, input);
          return apiSuccess(await requireIntegration(id, userId), 201);
        }),
    },
  },
});
