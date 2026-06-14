import { createFileRoute } from "@tanstack/react-router";

import { handleAuthCorsPreflight, handleAuthRequest } from "#/lib/auth-cors.ts";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: async ({ request }) => handleAuthRequest(request),
      POST: async ({ request }) => handleAuthRequest(request),
      OPTIONS: async ({ request }) =>
        handleAuthCorsPreflight(request) ?? new Response(null, { status: 405 }),
    },
  },
});
