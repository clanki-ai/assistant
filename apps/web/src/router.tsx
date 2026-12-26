import { captureReactException } from "@sentry/react";
import { createRouter } from "@tanstack/react-router";

import { ErrorPage } from "#/components/ErrorPage.tsx";
import { NeutralScreen } from "#/components/NeutralScreen.tsx";
import { NotFoundPage } from "#/components/NotFoundPage.tsx";
import { routeTree } from "./routeTree.gen";

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  defaultNotFoundComponent: NotFoundPage,
  defaultErrorComponent: ErrorPage,
  // Caught errors do not reach the error boundary of Sentry.
  defaultOnCatch: (error, info) => {
    captureReactException(error, info);
  },
  // A slow navigation keeps the current page, with its chat, on the screen.
  defaultPendingComponent: NeutralScreen,
  defaultPendingMs: Infinity,
  defaultPendingMinMs: 0,
});

declare module "@tanstack/react-router" {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- merges with the router's own interface
  interface Register {
    router: typeof router;
  }
}
