import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { connectAccountApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { readAccountEmail } from "#/lib/connect/account.ts";
import { disconnectFromAccount, signInToConnect } from "#/lib/connect/service.ts";

export const connectAccountRoute = defineRoute(connectAccountApi, {
  GET: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.map(readAccountEmail, (account) => apiSuccess(account)),
    ),
  POST: ({ request }) =>
    runDesktopApiEffect(request, () => Effect.map(signInToConnect, (state) => apiSuccess(state))),
  DELETE: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.map(disconnectFromAccount, (state) => apiSuccess(state)),
    ),
});
