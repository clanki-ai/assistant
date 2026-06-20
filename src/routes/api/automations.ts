import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import {
  createAutomation,
  listAutomations,
} from "#/lib/automations/registry.ts";
import { createAutomationSchema } from "#/lib/automations/types.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

export const Route = createFileRoute("/api/automations")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const userId = await requireUserId(request);
          const automations = await listAutomations(userId);
          return apiSuccess(automations);
        } catch (error) {
          return handleApiError(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const userId = await requireUserId(request);
          const body = await parseJsonBody(request);
          const parsed = createAutomationSchema.safeParse(body);

          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const automation = await createAutomation(userId, parsed.data);
          return apiSuccess(automation, 201);
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
