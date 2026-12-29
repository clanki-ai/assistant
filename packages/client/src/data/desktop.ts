/** For the pages in the desktop app. The app itself answers these. */
import {
  DESKTOP_APP_ORIGIN,
  desktopAppUpdateApi,
  desktopConnectionApi,
  desktopLinkApi,
  desktopServerChoiceApi,
} from "@clanki/contracts/api/desktop";

import { defineQuery } from "../cache.ts";
import type { Connection } from "../platform.ts";
import { request, requestAt } from "../request.ts";

/** The page can come from a server, whose requests go there. */
const app: Connection = { type: "token", origin: DESKTOP_APP_ORIGIN, token: null };

export const appUpdateQuery = defineQuery(() => ({
  load: requestAt(app, desktopAppUpdateApi, "GET"),
  refreshEvery: "1 minute",
}));

/** The app closes, and opens again as the new version. */
export const installAppUpdate = requestAt(app, desktopAppUpdateApi, "POST");

export const openServerChoice = requestAt(app, desktopServerChoiceApi, "POST");

/** From the pages of the server on the other computer. */
export const leaveOtherComputer = requestAt(app, desktopConnectionApi, "DELETE");

export const loadDesktopConnection = request(desktopConnectionApi, "GET");

export const describeLink = (link: string) => request(desktopLinkApi, "POST", { body: { link } });

export const connectDesktop = (link: string) =>
  request(desktopConnectionApi, "PUT", { body: { link } });

export const retryDesktop = request(desktopConnectionApi, "POST");

export const runOnThisComputer = request(desktopConnectionApi, "DELETE");
