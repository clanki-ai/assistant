import { createFileRoute } from "@tanstack/react-router";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import {
  deleteAutomation,
  requireAutomation,
  updateAutomation,
} from "#/lib/automations/registry.ts";
import { updateAutomationSchema } from "@clanki/contracts/automations/types";

export const Route = createFileRoute("/api/automations/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "automation id");
          const automation = await requireAutomation(id, userId);
          return apiSuccess(automation);
        }),
      PATCH: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "automation id");
          const body = await parseApiBody(request, updateAutomationSchema);
          const automation = await updateAutomation(id, userId, body);
          return apiSuccess(automation);
        }),
      DELETE: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const id = requirePositiveIntParam(params.id, "automation id");
          await deleteAutomation(id, userId);
          return apiSuccess({ deleted: true });
        }),
    },
  },
});
