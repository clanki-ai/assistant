import { createFileRoute } from "@tanstack/react-router";
import {
  chat,
  chatParamsFromRequest,
  maxIterations,
  toServerSentEventsResponse,
} from "@tanstack/ai";

import { createChatAdapter } from "#/lib/ai/index.ts";
import {
  ONTOLOGY_AGENT_MAX_ITERATIONS,
  ONTOLOGY_SYSTEM_PROMPT,
  createOntologyServerTools,
} from "#/lib/ai/tools/index.ts";
import { handleApiError } from "#/lib/api/response.ts";
import { getPostHogClient } from "#/lib/posthog-server.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const params = await chatParamsFromRequest(request);
          const adapter = createChatAdapter();
          const session = await getSessionFromRequest(request);

          if (session?.user.id) {
            getPostHogClient().capture({
              distinctId: session.user.id,
              event: "chat_completed",
              properties: {
                message_count: params.messages.length,
                $session_id: request.headers.get("X-PostHog-Session-Id") ?? undefined,
              },
            });
          }

          const response = chat({
            adapter,
            stream: true,
            messages: params.messages,
            tools: createOntologyServerTools(),
            systemPrompts: [ONTOLOGY_SYSTEM_PROMPT],
            agentLoopStrategy: maxIterations(ONTOLOGY_AGENT_MAX_ITERATIONS),
          });

          return toServerSentEventsResponse(response);
        } catch (error) {
          if (error instanceof Response) {
            return error;
          }

          return handleApiError(error);
        }
      },
    },
  },
});
