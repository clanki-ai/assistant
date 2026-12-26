import * as Effect from "effect/Effect";

import { notificationsApi } from "@clanki/contracts/api/endpoints";

import { defineQuery, invalidate, reload, show } from "../cache.ts";
import { request } from "../request.ts";

/** Whether the server sends notifications to this phone. */
export const notificationsQuery = defineQuery(() => ({
  load: request(notificationsApi, "GET"),
  staleAfter: 0,
}));

export const reloadNotifications = reload(notificationsQuery());

/** `token` is what Expo calls this phone. */
export const turnOnNotifications = (token: string) =>
  request(notificationsApi, "PUT", { body: { token } }).pipe(
    Effect.tap((state) => show(notificationsQuery(), state)),
    // The server can have done it when only its answer got lost.
    Effect.tapError(() => invalidate(notificationsQuery())),
  );

export const turnOffNotifications = request(notificationsApi, "DELETE").pipe(
  Effect.tap((state) => show(notificationsQuery(), state)),
  Effect.tapError(() => invalidate(notificationsQuery())),
);
