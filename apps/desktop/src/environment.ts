import { join } from "node:path";

import { getClankiHome } from "@clanki/home";

type Environment = {
  /** Holds `.env`, `data/` and `logs/`. */
  home: string;
  /** Electron's own data: cookies, browser storage and the port. Null for its default folder. */
  profile: string | null;
  /** Shows no window, dock icon or dialog, and opens no links in the browser. */
  hidden: boolean;
  /** A development server to show instead of starting the built one. */
  devServerUrl: string | null;
};

type Variables = Record<string, string | undefined>;

/**
 * Reads the variables that select a separate copy of the app:
 * - `CLANKI_HOME` moves everything it stores, including the profile, so copies share nothing.
 * - `CLANKI_DESKTOP_HIDDEN=1` keeps it off the screen. `hidden.ts` reads `CLANKI_DESKTOP_LAUNCHER`.
 * - `CLANKI_DESKTOP_DEV_SERVER` is set by `scripts/start.ts`. A packaged app ignores it, because
 *   the page it shows is trusted.
 *
 * Only agents and CI run it hidden. They must not use the owner's `~/.clanki`, the default, so a
 * hidden app needs `CLANKI_HOME`.
 */
export function parseEnvironment(env: Variables, isPackaged: boolean): Environment {
  const hasOwnHome = Boolean(env.CLANKI_HOME?.trim());
  if (env.CLANKI_DESKTOP_HIDDEN === "1" && !hasOwnHome) {
    throw new Error("A hidden app needs its own data. Set CLANKI_HOME to a temporary folder.");
  }
  const home = getClankiHome(env);

  return {
    home,
    profile: hasOwnHome || !isPackaged ? join(home, "desktop-profile") : null,
    hidden: env.CLANKI_DESKTOP_HIDDEN === "1",
    devServerUrl: isPackaged ? null : (env.CLANKI_DESKTOP_DEV_SERVER ?? null),
  };
}
