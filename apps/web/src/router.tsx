import { captureReactException } from "@sentry/react";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";

import { ErrorPage } from "#/components/ErrorPage.tsx";
import { NeutralScreen } from "#/components/NeutralScreen.tsx";
import { NotFoundPage } from "#/components/NotFoundPage.tsx";
import { getScriptNonce } from "#/lib/script-nonce.ts";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    ssr: { nonce: getScriptNonce() },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: NotFoundPage,
    defaultErrorComponent: ErrorPage,
    // Caught errors do not reach the error boundary of Sentry.
    defaultOnCatch: (error, info) => {
      captureReactException(error, info);
    },
    // The page that the server sends. `client.tsx` replaces it once the first page has loaded. After
    // that, a slow navigation keeps the current page, with its chat, on the screen.
    defaultPendingComponent: NeutralScreen,
    defaultPendingMs: Infinity,
    defaultPendingMinMs: 0,
  });

  return router;
}

declare module "@tanstack/react-router" {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- merges with the router's own interface
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
