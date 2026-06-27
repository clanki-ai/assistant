import { createFileRoute } from "@tanstack/react-router";
import { chatParamsFromRequest, maxIterations, toServerSentEventsResponse } from "@tanstack/ai";

import { ONTOLOGY_CHAT_MODEL_OPTIONS, streamOntologyChat } from "#/lib/ai/chat-stream.ts";
import { createChatAdapter } from "#/lib/ai/index.ts";
import {
  ONTOLOGY_AGENT_MAX_ITERATIONS,
  ONTOLOGY_SYSTEM_PROMPT,
  createOntologyServerTools,
} from "#/lib/ai/tools/index.ts";
import { runApiHandler } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        runApiHandler(async () => {
          const params = await chatParamsFromRequest(request);
          const adapter = createChatAdapter();

          const response = streamOntologyChat({
            adapter,
            messages: params.messages,
            tools: createOntologyServerTools(),
            systemPrompts: [ONTOLOGY_SYSTEM_PROMPT],
            modelOptions: ONTOLOGY_CHAT_MODEL_OPTIONS,
            agentLoopStrategy: maxIterations(ONTOLOGY_AGENT_MAX_ITERATIONS),
          });

          return toServerSentEventsResponse(response);
        }),
    },
  },
});
