import { createFileRoute } from "@tanstack/react-router";

import { apiError, apiSuccess, handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import {
  deleteAutomation,
  getAutomationById,
  updateAutomation,
} from "#/lib/automations/registry.ts";
import { updateAutomationSchema } from "#/lib/automations/types.ts";
import { requireUserId } from "#/lib/integrations/session.ts";

function parseAutomationId(raw: string) {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

export const Route = createFileRoute("/api/automations/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseAutomationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid automation id", 400);
          }

          const automation = await getAutomationById(id, userId);
          if (!automation) {
            return apiError("automation_not_found", `Automation ${id} not found`, 404);
          }

          return apiSuccess(automation);
        } catch (error) {
          return handleApiError(error);
        }
      },
      PATCH: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseAutomationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid automation id", 400);
          }

          const body = await parseJsonBody(request);
          const parsed = updateAutomationSchema.safeParse(body);
          if (!parsed.success) {
            return apiError(
              "validation_error",
              parsed.error.issues[0]?.message ?? "Invalid request body",
              400,
            );
          }

          const automation = await updateAutomation(id, userId, parsed.data);
          return apiSuccess(automation);
        } catch (error) {
          return handleApiError(error);
        }
      },
      DELETE: async ({ request, params }) => {
        try {
          const userId = await requireUserId(request);
          const id = parseAutomationId(params.id);
          if (id === null) {
            return apiError("validation_error", "Invalid automation id", 400);
          }

          await deleteAutomation(id, userId);
          return apiSuccess({ deleted: true });
        } catch (error) {
          return handleApiError(error);
        }
      },
    },
  },
});
