import { defineRoute } from "#/api/route.ts";
import { desktopUpdateApi, lookForUpdateApi } from "@clanki/contracts/api/endpoints";

import { lookForUpdate, runDesktopUpdate } from "#/lib/desktop-update.ts";

export const desktopUpdateRoute = defineRoute(desktopUpdateApi, {
  GET: () => runDesktopUpdate("check"),
  POST: () => runDesktopUpdate("install"),
});

export const lookForUpdateRoute = defineRoute(lookForUpdateApi, { POST: () => lookForUpdate });
