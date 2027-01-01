import { StrictMode } from "react";
import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";

import { router } from "#/router.tsx";

/** Before React renders, or a link that is opened then updates components that are still mounting. */
await router.load();
while (router.latestLoadPromise) {
  await router.latestLoadPromise;
}
// Or the router loads the first page again, and a one-time link works only once.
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
