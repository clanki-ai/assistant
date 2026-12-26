import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { notificationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import {
  hasNotifications,
  turnOffNotifications,
  turnOnNotifications,
} from "#/lib/notifications.ts";

export const notificationsRoute = defineRoute(notificationsApi, {
  GET: ({ request }) =>
    runAuthenticatedApiEffect(request, (_userId, session) =>
      Effect.map(hasNotifications(session), (isOn) => apiSuccess({ isOn })),
    ),
  PUT: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (_userId, session) =>
      Effect.gen(function* () {
        const { token } = yield* readBody();
        yield* turnOnNotifications(session, token);
        return apiSuccess({ isOn: true });
      }),
    ),
  DELETE: ({ request }) =>
    runAuthenticatedApiEffect(request, (_userId, session) =>
      Effect.as(turnOffNotifications(session), apiSuccess({ isOn: false })),
    ),
});
