import { checkSession, openSession, signOut as endSession } from "@clanki/client/data/session";
import { isClientError, Unreachable } from "@clanki/client/errors";
import type { SessionInfo } from "@clanki/contracts/api/schemas";
import { client } from "#/lib/client.ts";

// The session, for routes and for pages that still use React Query.

/** Null without access. Only decides which page to show: the server checks every request itself. */
export function fetchSession(): Promise<SessionInfo | null> {
  return client.run(checkSession);
}

/** Opens a session for this browser. Returns why it could not, or null when it did. */
export async function redeemLink(link: string): Promise<string | null> {
  try {
    await client.run(openSession({ link }));
    return null;
  } catch (error) {
    if (isClientError(error) && !(error instanceof Unreachable)) {
      return error.message;
    }
    throw error;
  }
}

/** Ends the session of this browser, or everything that has access. */
export function signOut(options: { everywhere?: boolean }): Promise<void> {
  return client.run(endSession(options));
}
