import { notesApi } from "@clanki/contracts/api/endpoints";

import { defineQuery } from "../cache.ts";
import { request } from "../request.ts";

export const notesQuery = defineQuery(() => ({ load: request(notesApi, "GET") }));
