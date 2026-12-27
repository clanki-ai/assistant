/** For the page of the desktop app that chooses a server. The app itself answers these. */
import { desktopConnectionApi, desktopLinkApi } from "@clanki/contracts/api/desktop";

import { request } from "../request.ts";

export const loadDesktopConnection = request(desktopConnectionApi, "GET");

export const describeLink = (link: string) => request(desktopLinkApi, "POST", { body: { link } });

export const connectDesktop = (link: string) =>
  request(desktopConnectionApi, "PUT", { body: { link } });

export const retryDesktop = request(desktopConnectionApi, "POST");

export const returnToOwnServer = request(desktopConnectionApi, "DELETE");
