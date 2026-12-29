import { defineRoute } from "#/api/route.ts";
import { notesApi } from "@clanki/contracts/api/endpoints";

import { listNotes } from "#/lib/notes.ts";

export const notesRoute = defineRoute(notesApi, {
  GET: ({ userId }) => listNotes(userId),
});
