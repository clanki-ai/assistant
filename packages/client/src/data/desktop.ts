/** For the pages in the desktop app. The app itself answers these. */
import * as Effect from "effect/Effect";

import {
  DESKTOP_APP_ORIGIN,
  desktopAppUpdateApi,
  desktopConnectionApi,
  desktopLinkApi,
  desktopLoginStartApi,
  desktopServerChoiceApi,
  lookForAppUpdateApi,
} from "@clanki/contracts/api/desktop";

import { defineQuery, peek, show } from "../cache.ts";
import type { Connection } from "../platform.ts";
import { request, requestAt } from "../request.ts";
import { desktopUpdateQuery, followLook, updateComputer } from "./account.ts";

/** The page can come from a server, whose requests go there. */
const app: Connection = { type: "token", origin: DESKTOP_APP_ORIGIN, token: null };

export const appUpdateQuery = defineQuery(() => ({
  load: requestAt(app, desktopAppUpdateApi, "GET"),
  refreshEvery: "1 minute",
}));

/** Has the app look for a newer one of itself now. Only for a screen about versions. */
export const lookForAppUpdateQuery = defineQuery(() => ({
  load: followLook(
    appUpdateQuery(),
    requestAt(app, lookForAppUpdateApi, "POST"),
    requestAt(app, desktopAppUpdateApi, "GET"),
  ),
}));

/**
 * Updates the server and this app, or the one of them that has an update. The app goes last, because
 * it closes and opens again. It stays when the server did not get its update, to show why.
 */
export const updateServerAndApp = Effect.gen(function* () {
  if ((yield* peek(desktopUpdateQuery()))?.version) {
    yield* updateComputer;
    if ((yield* peek(desktopUpdateQuery()))?.hasFailed) {
      return;
    }
  }
  if ((yield* peek(appUpdateQuery()))?.version) {
    yield* requestAt(app, desktopAppUpdateApi, "POST");
  }
});

export const openServerChoice = requestAt(app, desktopServerChoiceApi, "POST");

export const loginStartQuery = defineQuery(() => ({
  load: requestAt(app, desktopLoginStartApi, "GET"),
  staleAfter: 0,
  // The user can change it in System Settings, next to this window.
  refreshEvery: "3 seconds",
}));

export const switchLoginStart = (isOn: boolean) =>
  requestAt(app, desktopLoginStartApi, "PUT", { body: { isOn } }).pipe(
    Effect.tap((state) => show(loginStartQuery(), state)),
  );

/** From the pages of the server on the other computer. */
export const leaveOtherComputer = requestAt(app, desktopConnectionApi, "DELETE");

export const loadDesktopConnection = request(desktopConnectionApi, "GET");

export const describeLink = (link: string) => request(desktopLinkApi, "POST", { body: { link } });

export const connectDesktop = (link: string) =>
  request(desktopConnectionApi, "PUT", { body: { link } });

export const retryDesktop = request(desktopConnectionApi, "POST");

export const runOnThisComputer = request(desktopConnectionApi, "DELETE");
