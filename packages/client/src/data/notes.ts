import { notesApi } from "@clanki/contracts/api/endpoints";

import { defineQuery, reload } from "../cache.ts";
import { request } from "../request.ts";

export const notesQuery = defineQuery(() => ({ load: request(notesApi, "GET") }));

export const reloadNotes = reload(notesQuery());
