import { join } from "node:path";

import { getClankiHome } from "@clanki/home";

type Environment = {
  home: string;
  /** With the data, because another app can already use the folder that Electron would pick. */
  profile: string;
  hidden: boolean;
  /**
   * From source, `scripts/start.ts` runs the server, because the installed one is not of this checkout.
   */
  sourceServer: {
    origin: string;
    /** Its pages come from the development server, so there may be no build of them for this app. */
    isDevelopment: boolean;
    /** It had no data yet, so the app asks where Clanki runs. */
    isFirstStart: boolean;
  } | null;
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
    // The window trusts its pages, so a packaged app does not take the address.
    sourceServer:
      isPackaged || env.CLANKI_DESKTOP_SERVER === undefined
        ? null
        : {
            origin: env.CLANKI_DESKTOP_SERVER,
            isDevelopment: env.CLANKI_DESKTOP_DEVELOPMENT === "1",
            isFirstStart: env.CLANKI_DESKTOP_FIRST_START === "1",
          },
    updateFeed: env.CLANKI_UPDATE_FEED ?? null,
  };
}
