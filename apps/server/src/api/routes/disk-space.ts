import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { diskSpaceApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { readDiskSpace } from "#/lib/disk-space.ts";

export const diskSpaceRoute = defineRoute(diskSpaceApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.map(readDiskSpace, (space) => apiSuccess(space)),
    ),
});
