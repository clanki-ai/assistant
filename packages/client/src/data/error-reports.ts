import * as Effect from "effect/Effect";

import { errorReportsApi } from "@clanki/contracts/api/endpoints";

import { defineQuery, optimistic } from "../cache.ts";
import { request } from "../request.ts";

/** Null for a server from before it could send them. */
export const errorReportsQuery = defineQuery(() => ({
  load: request(errorReportsApi, "GET").pipe(
    Effect.catchTag("Refused", (error) =>
      error.code === "not_found" ? Effect.succeed(null) : Effect.fail(error),
    ),
  ),
}));

export const ERROR_REPORTS_DESCRIPTION =
  "When something goes wrong, the makers of Clanki see what happened and can fix it. A report can contain small pieces of your data.";

export const switchErrorReports = (isOn: boolean) =>
  optimistic(
    errorReportsQuery(),
    (reports) => reports && { ...reports, isOn },
    request(errorReportsApi, "PUT", { body: { isOn } }),
  );

export const sendErrorReport = (envelope: string) =>
  request(errorReportsApi, "POST", { body: { envelope } });
