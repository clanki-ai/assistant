import { defineRoute } from "#/api/route.ts";
import { desktopUpdateApi } from "@clanki/contracts/api/endpoints";

import { runDesktopUpdate } from "#/lib/desktop-update.ts";

export const desktopUpdateRoute = defineRoute(desktopUpdateApi, {
  GET: () => runDesktopUpdate("check"),
  POST: () => runDesktopUpdate("install"),
});
