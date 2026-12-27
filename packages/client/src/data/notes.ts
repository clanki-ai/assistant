import { notesApi } from "@clanki/contracts/api/endpoints";

import { defineQuery } from "../cache.ts";
import { request } from "../request.ts";

/** Only the assistant changes notes, in any chat. */
export const notesQuery = defineQuery(() => ({
  load: request(notesApi, "GET"),
  staleAfter: 0,
}));
