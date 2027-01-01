import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { errorReportsApi } from "@clanki/contracts/api/endpoints";

import { loadErrorReports, passOnErrorReport, switchErrorReports } from "#/lib/error-reports.ts";

/** What Sentry accepts for one error. */
const MAX_BODY_BYTES = 1_000_000;

export const errorReportsRoute = defineRoute(errorReportsApi, {
  GET: () => loadErrorReports,
  PUT: ({ readBody }) =>
    Effect.gen(function* () {
      const { isOn } = yield* readBody();
      yield* switchErrorReports(isOn);
      return yield* loadErrorReports;
    }),
  POST: ({ readBody }) =>
    Effect.gen(function* () {
      const { envelope } = yield* readBody(MAX_BODY_BYTES);
      yield* passOnErrorReport(envelope);
      return null;
    }),
});
