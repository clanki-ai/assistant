import { createStart } from "@tanstack/react-start";

import { apiAuthRequestMiddleware, authFunctionMiddleware } from "#/lib/auth-middleware.ts";

export const startInstance = createStart(() => ({
  requestMiddleware: [apiAuthRequestMiddleware],
  functionMiddleware: [authFunctionMiddleware],
}));
