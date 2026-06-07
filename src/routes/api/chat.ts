import { createFileRoute } from "@tanstack/react-router";
import { chat, chatParamsFromRequest, toServerSentEventsResponse } from "@tanstack/ai";

import { createChatAdapter } from "#/lib/ai/index.ts";
import { handleApiError } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const params = await chatParamsFromRequest(request);
          const adapter = createChatAdapter();

          const response = chat({
            adapter,
            stream: true,
            messages: params.messages,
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
