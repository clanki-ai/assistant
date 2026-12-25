import { createStart } from "@tanstack/react-start";

import { apiAuthRequestMiddleware } from "#/lib/auth-middleware.ts";

export const startInstance = createStart(() => ({
  // The server sends an empty page. Pages check the session and load their data in the browser.
  defaultSsr: false,
  requestMiddleware: [apiAuthRequestMiddleware],
}));
