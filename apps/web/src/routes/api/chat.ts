import { createFileRoute } from "@tanstack/react-router";
import {
  chat,
  chatParamsFromRequest,
  maxIterations,
  toServerSentEventsResponse,
} from "@tanstack/ai";

import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { createChatAdapter } from "#/lib/ai/index.ts";
import { ToolCallLog } from "#/lib/ai/tool-call-log.ts";
import {
  ONTOLOGY_AGENT_MAX_ITERATIONS,
  ONTOLOGY_SYSTEM_PROMPT,
  createOntologyServerTools,
} from "#/lib/ai/tools/index.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        runAuthenticatedApiHandler(request, async (userId) => {
          const params = await chatParamsFromRequest(request);
          const toolCalls = new ToolCallLog(userId);
          const adapter = toolCalls.watchAdapter(createChatAdapter());
          await toolCalls.recordDenials(params.messages);

          // Stopping the chat closes the stream, which stops the agent run behind it.
          const abortController = new AbortController();

          const response = chat({
            adapter,
            abortController,
            stream: true,
            messages: params.messages,
            tools: toolCalls.watchTools(createOntologyServerTools()),
            middleware: [toolCalls.middleware],
            systemPrompts: [ONTOLOGY_SYSTEM_PROMPT],
            agentLoopStrategy: maxIterations(ONTOLOGY_AGENT_MAX_ITERATIONS),
          });

          return toServerSentEventsResponse(response, { abortController });
        }),
    },
  },
});
