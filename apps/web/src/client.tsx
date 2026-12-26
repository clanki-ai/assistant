import { StrictMode } from "react";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";

import { SENTRY_CLIENT_DSN } from "#/lib/sentry/config.ts";
import { router } from "#/router.tsx";
import { log } from "@clanki/contracts/log";
import { registerOfflinePage } from "#/lib/offline-page.ts";

registerOfflinePage();

if (SENTRY_CLIENT_DSN) {
  // Before anything renders, or it misses what fails in the first moments. Without a DSN nobody loads it.
  await import("#/lib/sentry/start.ts").then(
    ({ startSentry }) => startSentry(router),
    (error: unknown) => log.warn(error),
  );
}

/**
 * Loads the first page, including redirects, before React renders. Until then, the browser shows the
 * "Loading…" of `index.html`. If React rendered at the same time, a link that is opened in that moment
 * would make the router update components that React is still mounting, which then fail.
 */
await router.load();
while (router.latestLoadPromise) {
  await router.latestLoadPromise;
}
// Tells the router that the first page is there, or it loads it again. A one-time link works only once.
router.ssr = { manifest: undefined };

const root = document.querySelector("#root");
if (!root) {
  throw new Error("The page has no place for the app.");
}
createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
