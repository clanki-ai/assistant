import { receiveLink } from "#/lib/opened-link.ts";
import { getSession } from "#/lib/session.ts";

/**
 * Every app and website can open our links. One to an unknown screen crashes a release build, so
 * none opens a screen, and only the pairing screen gets to see them.
 */
export function redirectSystemPath({ path }: { path: string }): null {
  if (path.startsWith("clanki://connect?") && getSession() === null) {
    receiveLink(path);
  }
  return null;
}
