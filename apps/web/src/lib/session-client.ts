import { queryOptions } from "@tanstack/react-query";

import { ApiError, apiRequest } from "#/lib/api/client.ts";
import { sessionApi, sessionsApi } from "@clanki/contracts/api/endpoints";
import type { SessionInfo } from "@clanki/contracts/api/schemas";

/** Null without access. Only decides which page to show: the server checks every request itself. */
export async function fetchSession(): Promise<SessionInfo | null> {
  try {
    return await apiRequest(sessionApi, "GET");
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthorized") {
      return null;
    }
    throw error;
  }
}

export const sessionQueryOptions = queryOptions({
  queryKey: ["session"],
  queryFn: fetchSession,
  staleTime: 0,
});

/** Opens a session for this browser. Returns why it could not, or null when it did. */
export async function redeemLink(token: string): Promise<string | null> {
  try {
    await apiRequest(sessionApi, "POST", { body: { link: token } });
    return null;
  } catch (error) {
    if (error instanceof ApiError && error.code !== "unreachable") {
      return error.message;
    }
    throw error;
  }
}

/** Ends the session of this browser, or everything that has access. */
export async function signOut({ everywhere = false } = {}): Promise<void> {
  await (everywhere ? apiRequest(sessionsApi, "DELETE") : apiRequest(sessionApi, "DELETE"));
}
