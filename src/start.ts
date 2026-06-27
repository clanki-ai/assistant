import { createStart } from "@tanstack/react-start";

import { apiAuthRequestMiddleware, authFunctionMiddleware } from "#/lib/auth-middleware.ts";
import { documentAuthRequestMiddleware } from "#/lib/document-auth-middleware.ts";
import { transientRetryFetch } from "#/lib/server-fn-fetch.ts";

export const startInstance = createStart(() => ({
  requestMiddleware: [documentAuthRequestMiddleware, apiAuthRequestMiddleware],
  functionMiddleware: [authFunctionMiddleware],
  serverFns: {
    fetch: transientRetryFetch,
  },
}));
