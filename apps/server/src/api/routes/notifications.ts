import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { notificationsApi } from "@clanki/contracts/api/endpoints";

import {
  hasNotifications,
  turnOffNotifications,
  turnOnNotifications,
} from "#/lib/notifications.ts";

export const notificationsRoute = defineRoute(notificationsApi, {
  GET: ({ session }) => Effect.map(hasNotifications(session), (isOn) => ({ isOn })),
  PUT: ({ session, readBody }) =>
    Effect.gen(function* () {
      const { token } = yield* readBody();
      yield* turnOnNotifications(session, token);
      return { isOn: true };
    }),
  DELETE: ({ session }) => Effect.as(turnOffNotifications(session), { isOn: false }),
});
