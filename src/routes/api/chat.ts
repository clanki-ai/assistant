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
import { requireApiSession } from "#/lib/api/auth.ts";
import { handleApiError } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await requireApiSession(request);
          if (auth.error) return auth.error;

          const params = await chatParamsFromRequest(request);
          const adapter = createChatAdapter();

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
