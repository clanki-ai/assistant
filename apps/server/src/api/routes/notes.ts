import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { notesApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listNotes } from "#/lib/notes.ts";

export const notesRoute = defineRoute(notesApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listNotes(userId), (notes) => apiSuccess(notes)),
    ),
});
