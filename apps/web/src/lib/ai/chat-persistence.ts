import type { ChatClientPersistence, UIMessage } from "@tanstack/ai-client";

import { storedUiMessagesSchema, type StoredUiMessage } from "#/lib/ai/chat-schemas.ts";
import { parseUnknownOrNull } from "#/lib/zod/json.ts";

const STORAGE_PREFIX = "ontology-chat:";

function storageKey(id: string) {
  return `${STORAGE_PREFIX}${id}`;
}

function reviveMessages(stored: Array<StoredUiMessage>): Array<UIMessage> {
  return stored.map((message) => ({
    id: message.id,
    role: message.role,
    parts: message.parts,
    createdAt:
      typeof message.createdAt === "string" ? new Date(message.createdAt) : message.createdAt,
  }));
}

export const chatPersistence: ChatClientPersistence = {
  getItem: (id) => {
    if (typeof window === "undefined") return null;

    const raw = window.localStorage.getItem(storageKey(id));
    if (!raw) return null;

    try {
      const parsed: unknown = JSON.parse(raw);
      const messages = parseUnknownOrNull(storedUiMessagesSchema, parsed);
      if (!messages) {
        return null;
      }
      return reviveMessages(messages);
    } catch {
      return null;
    }
  },
  setItem: (id, messages) => {
    if (typeof window === "undefined") return;

    window.localStorage.setItem(storageKey(id), JSON.stringify(messages));
  },
  removeItem: (id) => {
    if (typeof window === "undefined") return;

    window.localStorage.removeItem(storageKey(id));
  },
};
