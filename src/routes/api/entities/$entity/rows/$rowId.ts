import { createFileRoute } from "@tanstack/react-router";

import { requirePositiveIntFromNumber } from "#/lib/api/params.ts";
import { apiSuccess, parseApiBody, runApiHandler } from "#/lib/api/response.ts";
import { withRowWriteContextAsync } from "#/lib/automations/write-context.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { AppError } from "#/lib/errors.ts";
import { deleteRow, getRow, updateRow } from "#/lib/ontology/rows.ts";
import { updateRowBodySchema } from "#/lib/ontology/types.ts";

async function withOptionalApiWriteContext<T>(request: Request, fn: () => Promise<T>): Promise<T> {
  const session = await getSessionFromRequest(request);
  if (!session?.user.id) {
    return fn();
  }

  return withRowWriteContextAsync({ source: { type: "api", userId: session.user.id } }, fn);
}

export const Route = createFileRoute("/api/entities/$entity/rows/$rowId")({
  server: {
    handlers: {
      GET: async ({ params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await getRow(params.entity, rowId);
          if (!row) {
            throw new AppError(`Row with id ${rowId} not found`, "row_not_found", 404);
          }
          return apiSuccess(row);
        }),
      PATCH: async ({ request, params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const body = await parseApiBody(request, updateRowBodySchema);
          const row = await withOptionalApiWriteContext(request, () =>
            updateRow(params.entity, rowId, body.values),
          );
          return apiSuccess(row);
        }),
      DELETE: async ({ request, params }) =>
        runApiHandler(async () => {
          const rowId = requirePositiveIntFromNumber(params.rowId, "row id");
          const row = await withOptionalApiWriteContext(request, () =>
            deleteRow(params.entity, rowId),
          );
          return apiSuccess(row);
        }),
    },
  },
});
