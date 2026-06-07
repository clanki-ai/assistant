import type { ChatClientPersistence, UIMessage } from "@tanstack/ai-client";

const STORAGE_PREFIX = "ontology-chat:";

function storageKey(id: string) {
  return `${STORAGE_PREFIX}${id}`;
}

function reviveMessages(stored: Array<UIMessage>): Array<UIMessage> {
  return stored.map((message) => ({
    ...message,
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
      return reviveMessages(JSON.parse(raw) as Array<UIMessage>);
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
