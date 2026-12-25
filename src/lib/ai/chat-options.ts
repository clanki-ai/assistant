import { createChatClientOptions } from "@tanstack/ai-client";
import { fetchServerSentEvents } from "@tanstack/ai-react";

import { chatPersistence } from "#/lib/ai/chat-persistence.ts";
import { apiFailureSchema } from "#/lib/api/schemas.ts";
import { ontologyChatTools, type ChatMessage, type ChatMessages } from "#/lib/ai/chat-tools.ts";

/** Surfaces the server's own message, e.g. that no AI provider is configured. */
const fetchChat: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (!response.ok) {
    const failure = apiFailureSchema.safeParse(await response.json().catch(() => null));
    if (failure.success) {
      throw new Error(failure.data.error.message);
    }
  }
  return response;
};

export const CHAT_ID = "ontology";

export const chatOptions = createChatClientOptions({
  id: CHAT_ID,
  connection: fetchServerSentEvents("/api/chat", { fetchClient: fetchChat }),
  tools: ontologyChatTools,
  persistence: chatPersistence,
});

export type { ChatMessage, ChatMessages };
