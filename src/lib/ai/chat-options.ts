import { createChatClientOptions } from "@tanstack/ai-client";
import { fetchServerSentEvents } from "@tanstack/ai-react";

import { chatPersistence, flushChatPersistence } from "#/lib/ai/chat-persistence.ts";
import { ontologyChatTools, type ChatMessage, type ChatMessages } from "#/lib/ai/chat-tools.ts";

export const CHAT_ID = "ontology";

export const chatOptions = createChatClientOptions({
  id: CHAT_ID,
  connection: fetchServerSentEvents("/api/chat"),
  tools: ontologyChatTools,
  persistence: chatPersistence,
  onFinish: () => {
    flushChatPersistence(CHAT_ID);
  },
});

export type { ChatMessage, ChatMessages };
