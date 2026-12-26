import { createFileRoute } from "@tanstack/react-router";

import { requireUserId } from "#/lib/api/authenticated.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import {
  deleteAutomation,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations/registry";
import { updateAutomationSchema } from "@clanki/contracts/automations/types";

export const Route = createFileRoute("/api/automations/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "automation id");
          const automation = await requireAutomation(id, userId);
          return apiSuccess(automation);
        }),
      PATCH: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "automation id");
          const body = await parseApiBody(request, updateAutomationSchema);
          const automation = await updateAutomation(id, userId, body);
          return apiSuccess(automation);
        }),
      DELETE: async ({ request, params }) =>
        runApiHandler(async () => {
          const userId = await requireUserId(request);
          const id = requirePositiveIntParam(params.id, "automation id");
          await deleteAutomation(id, userId);
          return apiSuccess({ deleted: true });
        }),
    },
  },
});
