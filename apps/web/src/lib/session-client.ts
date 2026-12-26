import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { fetchApi, readApiResponse } from "#/lib/api/client.ts";
import {
  apiFailureSchema,
  sessionInfoSchema,
  type SessionInfo,
} from "@clanki/contracts/api/schemas";
import { parseUnknownOrNull } from "@clanki/contracts/zod/json";

const PATH = "/api/session";

/** Null without access. Only decides which page to show: the server checks every request itself. */
export async function fetchSession(): Promise<SessionInfo | null> {
  const response = await fetchApi(PATH);
  return response.status === 401 ? null : readApiResponse(response, sessionInfoSchema);
}

export const sessionQueryOptions = queryOptions({
  queryKey: ["session"],
  queryFn: fetchSession,
  staleTime: 0,
});

/** Opens a session for this browser. Returns why it could not, or null when it did. */
export async function redeemLink(token: string): Promise<string | null> {
  const response = await fetchApi(PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link: token }),
  });
  if (response.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  return (
    parseUnknownOrNull(apiFailureSchema, body)?.error.message ?? "The link could not be checked."
  );
}

/** Ends the session of this browser, or everything that has access. */
export async function signOut({ everywhere = false } = {}): Promise<void> {
  const response = await fetchApi(everywhere ? "/api/sessions" : PATH, { method: "DELETE" });
  if (!response.ok) {
    await readApiResponse(response, z.unknown());
  }
}
