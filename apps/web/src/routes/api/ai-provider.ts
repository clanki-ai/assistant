import { createFileRoute } from "@tanstack/react-router";

import { getConfig } from "#/config/index.ts";
import { createAiProvider } from "#/lib/ai/providers/index.ts";
import type { AiProviderInfo } from "#/lib/api/ai-provider.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/ai-provider")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          const { ai, dataDir } = getConfig();
          const provider = ai.provider
            ? createAiProvider(ai.provider, { dataDirectory: dataDir })
            : undefined;

          return apiSuccess<AiProviderInfo>({
            configured: ai.provider ?? null,
            provider: provider
              ? {
                  displayName: provider.displayName,
                  models: {
                    chat: ai.chatModel ?? provider.defaultModels.chat,
                    automation: ai.automationModel ?? provider.defaultModels.automation,
                  },
                  status: await provider.status(),
                }
              : null,
          });
        }),
    },
  },
});
