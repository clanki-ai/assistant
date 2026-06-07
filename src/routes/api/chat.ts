import { createFileRoute } from "@tanstack/react-router";
import {
  chat,
  chatParamsFromRequest,
  maxIterations,
  toServerSentEventsResponse,
} from "@tanstack/ai";

import { createChatAdapter, resolveChatModel } from "#/lib/ai/index.ts";
import {
  ONTOLOGY_AGENT_MAX_ITERATIONS,
  ONTOLOGY_SYSTEM_PROMPT,
  createOntologyServerTools,
} from "#/lib/ai/tools/index.ts";
import { handleApiError } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const params = await chatParamsFromRequest(request);
          const model = resolveChatModel(params.forwardedProps);
          const adapter = createChatAdapter(model);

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
