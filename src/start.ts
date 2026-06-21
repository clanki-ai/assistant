import {
  sentryGlobalFunctionMiddleware,
  sentryGlobalRequestMiddleware,
} from "@sentry/tanstackstart-react";
import { createStart } from "@tanstack/react-start";

import { apiAuthRequestMiddleware, authFunctionMiddleware } from "#/lib/auth-middleware.ts";
import { documentAuthRequestMiddleware } from "#/lib/document-auth-middleware.ts";

export const startInstance = createStart(() => ({
  requestMiddleware: [
    sentryGlobalRequestMiddleware,
    documentAuthRequestMiddleware,
    apiAuthRequestMiddleware,
  ],
  functionMiddleware: [sentryGlobalFunctionMiddleware, authFunctionMiddleware],
}));
