import { createAuthClient } from "better-auth/react";

import { getClientAuthBaseUrl } from "#/lib/auth-config.ts";

export const authClient = createAuthClient({
  baseURL: getClientAuthBaseUrl(),
});
