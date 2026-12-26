import { StrictMode, startTransition } from "react";
import { RouterProvider } from "@tanstack/react-router";
import { hydrateStart } from "@tanstack/react-start/client";
import { hydrateRoot } from "react-dom/client";

import { registerOfflinePage } from "#/lib/offline-page.ts";

// Earlier versions kept the name and email of the user, and the theme, in these cookies, for up to a year.
document.cookie = "ontology_auth_hint=; Path=/; Max-Age=0; SameSite=Lax";
document.cookie = "ontology_theme=; Path=/; Max-Age=0; SameSite=Lax";

registerOfflinePage();

/**
 * Loads the first page, including redirects, before React renders. Until then, the browser shows the
 * loading page that the server sent. The default entry renders at the same time, and then the router
 * may update components that React is still mounting.
 */
const router = await hydrateStart();
while (router.latestLoadPromise) {
  await router.latestLoadPromise;
}

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
});
