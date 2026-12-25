import { createContext, use } from "react";
import { useChat } from "@tanstack/ai-react";

import { chatOptions, type ChatMessage } from "#/lib/ai/chat-options.ts";

function useOpenChat() {
  return useChat(chatOptions);
}

const ChatSessionContext = createContext<ReturnType<typeof useOpenChat> | null>(null);

/** Keeps the chat outside its page, so the sidebar can list it and an answer survives navigation. */
export function ChatSessionProvider({ children }: { children: React.ReactNode }) {
  return <ChatSessionContext value={useOpenChat()}>{children}</ChatSessionContext>;
}

export function useChatSession() {
  const session = use(ChatSessionContext);
  if (!session) {
    throw new Error("useChatSession must be used within a ChatSessionProvider.");
  }
  return session;
}

/** The first thing the user wrote. Undefined for an empty chat. */
export function getChatTitle(messages: ChatMessage[]): string | undefined {
  if (messages.length === 0) {
    return undefined;
  }
  for (const message of messages) {
    for (const part of message.role === "user" ? message.parts : []) {
      if (part.type === "text" && part.content.trim()) {
        return part.content.trim();
      }
    }
  }
  return "Untitled chat";
}
