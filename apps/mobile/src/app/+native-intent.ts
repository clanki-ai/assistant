import { getSpace } from "@clanki/client/platform";
import { readAppLink } from "#/lib/app-link.ts";
import { receiveLink } from "#/lib/opened-link.ts";
import { getSession } from "#/lib/session.ts";

/**
 * Every app and website can open our links. One to an unknown screen crashes a release build, so
 * only that of an app on the Home Screen opens a screen, and only the pairing screen gets to see
 * the others.
 */
export function redirectSystemPath({ path }: { path: string }): string | null {
  const session = getSession();
  // A guest who was removed only finds out after they opened their new link, which then waits.
  const canConnect = session === null || getSpace(session) !== null;
  if (path.startsWith("clanki://connect?") && canConnect) {
    receiveLink(path);
  }
  return readAppLink(path);
}
