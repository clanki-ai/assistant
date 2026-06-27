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

function serializeMessages(messages: Array<UIMessage>): Array<StoredUiMessage> {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    parts: message.parts,
    ...(message.createdAt !== undefined ? { createdAt: message.createdAt } : {}),
  }));
}

function writeMessages(id: string, messages: Array<UIMessage>) {
  window.localStorage.setItem(storageKey(id), JSON.stringify(serializeMessages(messages)));
}

function hasIncompleteAssistantTail(messages: Array<StoredUiMessage>) {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") {
    return false;
  }

  return last.parts.some((part) => part.type === "tool-call" && part.state === "input-streaming");
}

function sanitizeStoredMessages(messages: Array<StoredUiMessage>) {
  if (!hasIncompleteAssistantTail(messages)) {
    return messages;
  }

  return messages.slice(0, -1);
}

let persistenceStreaming = false;
let draftMessages: Array<UIMessage> | null = null;
let draftId: string | null = null;

export function setChatPersistenceStreaming(streaming: boolean) {
  persistenceStreaming = streaming;
}

export function flushChatPersistence(id: string) {
  if (draftId === id && draftMessages) {
    writeMessages(id, draftMessages);
  }

  draftMessages = null;
  draftId = null;
  persistenceStreaming = false;
}

export function abandonChatPersistenceDraft() {
  draftMessages = null;
  draftId = null;
  persistenceStreaming = false;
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

      const sanitized = sanitizeStoredMessages(messages);
      if (sanitized.length !== messages.length) {
        if (sanitized.length === 0) {
          window.localStorage.removeItem(storageKey(id));
          return null;
        }

        writeMessages(id, reviveMessages(sanitized));
      }

      return reviveMessages(sanitized);
    } catch {
      return null;
    }
  },
  setItem: (id, messages) => {
    if (typeof window === "undefined") return;

    if (persistenceStreaming) {
      draftMessages = messages;
      draftId = id;
      return;
    }

    draftMessages = null;
    draftId = null;
    writeMessages(id, messages);
  },
  removeItem: (id) => {
    if (typeof window === "undefined") return;

    if (draftId === id) {
      draftMessages = null;
      draftId = null;
    }

    window.localStorage.removeItem(storageKey(id));
  },
};
