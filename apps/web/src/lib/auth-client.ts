import { createAuthClient } from "better-auth/react";

import { apiRequest } from "#/lib/api/client.ts";
import { signInOptionsSchema } from "#/lib/api/schemas.ts";

/** Talks to the origin the page was served from. */
export const authClient = createAuthClient();

/** Null when signed out. Only decides which page to show: the server checks every request itself. */
export async function fetchSession() {
  const { data, error } = await authClient.getSession();
  if (error) {
    throw new Error(error.message ?? "Your session could not be checked");
  }
  return data;
}

export function fetchSignInOptions() {
  return apiRequest("/api/sign-in-options", signInOptionsSchema);
}
