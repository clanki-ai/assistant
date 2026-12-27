import { join } from "node:path";

import { getClankiHome } from "@clanki/home";

type Environment = {
  home: string;
  /** With the data, because another app can already use the folder that Electron would pick. */
  profile: string;
  hidden: boolean;
  devServerUrl: string | null;
  /** Where to look for updates instead of the releases on GitHub, to try one out. */
  updateFeed: string | null;
};

type Variables = Record<string, string | undefined>;

export function parseEnvironment(env: Variables, isPackaged: boolean): Environment {
  const hasOwnHome = Boolean(env.CLANKI_HOME?.trim());
  if (env.CLANKI_DESKTOP_HIDDEN === "1" && !hasOwnHome) {
    throw new Error("A hidden app needs its own data. Set CLANKI_HOME to a temporary folder.");
  }
  const home = getClankiHome(env);

  return {
    home,
    profile: join(home, "desktop-profile"),
    hidden: env.CLANKI_DESKTOP_HIDDEN === "1",
    // The window trusts this page, so a packaged app does not take the address.
    devServerUrl: isPackaged ? null : (env.CLANKI_DESKTOP_DEV_SERVER ?? null),
    updateFeed: env.CLANKI_UPDATE_FEED ?? null,
  };
}
