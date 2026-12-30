import { readAppLink } from "#/lib/app-link.ts";
import { receiveLink } from "#/lib/opened-link.ts";
import { getOpenConnection } from "#/lib/connections.ts";

/**
 * Every app and website can open our links. One to an unknown screen crashes a release build, so
 * only that of an app on the Home Screen opens a screen, and only the pairing screen gets to see
 * the others.
 */
export function redirectSystemPath({ path }: { path: string }): string | null {
  if (path.startsWith("clanki://connect?")) {
    receiveLink(path);
    // Without a connection, that screen is there already.
    return getOpenConnection() === null ? null : "/connect";
  }
  return readAppLink(path);
}
