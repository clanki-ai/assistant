import { appQueryApi } from "@clanki/contracts/api/endpoints";
import type { AppQueryRequest } from "@clanki/contracts/apps/query";

import { allowTime, request } from "../request.ts";

/** Fails with a message for whoever wrote the SQL. */
export const runAppQuery = (query: AppQueryRequest) =>
  request(appQueryApi, "POST", { body: query }).pipe(
    // The server can let a query wait for others, and then gives it a few seconds.
    allowTime("20 seconds"),
  );
