import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { checkoutHome } from "./server-location.ts";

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
 * - `CLANKI_DESKTOP_HIDDEN=1` keeps it off the screen.
 * - `CLANKI_DESKTOP_DEV_SERVER` is set by `scripts/start.ts`. A packaged app ignores it, because
 *   the page it shows is trusted.
 */
export function parseEnvironment(env: Variables, isPackaged: boolean): Environment {
  const customHome = env.CLANKI_HOME?.trim();
  const isolatedHome = customHome ? resolve(customHome) : isPackaged ? null : checkoutHome;

  return {
    home: isolatedHome ?? join(homedir(), ".clanki"),
    profile: isolatedHome && join(isolatedHome, "desktop-profile"),
    hidden: env.CLANKI_DESKTOP_HIDDEN === "1",
    devServerUrl: isPackaged ? null : (env.CLANKI_DESKTOP_DEV_SERVER ?? null),
  };
}
