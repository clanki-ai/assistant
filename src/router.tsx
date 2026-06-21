import * as Sentry from "@sentry/tanstackstart-react";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";

import NotFoundPage from "#/components/NotFoundPage.tsx";
import { getSentryClientOptions } from "#/lib/sentry/config.ts";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: NotFoundPage,
  });

  if (!router.isServer) {
    Sentry.init({
      ...getSentryClientOptions(),
      integrations: [Sentry.tanstackRouterBrowserTracingIntegration(router)],
    });
  }

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
