import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UIMessage } from "@tanstack/ai-client";

import {
  abandonChatPersistenceDraft,
  chatPersistence,
  flushChatPersistence,
  setChatPersistenceStreaming,
} from "#/lib/ai/chat-persistence.ts";

const CHAT_ID = "test-chat";

function createLocalStorageMock() {
  const store = new Map<string, string>();

  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function assistantMessage(id: string, content: string): UIMessage {
  return {
    id,
    role: "assistant",
    parts: [{ type: "text", content }],
  };
}

function userMessage(id: string, content: string): UIMessage {
  return {
    id,
    role: "user",
    parts: [{ type: "text", content }],
  };
}

describe("chatPersistence", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: createLocalStorageMock() });
    abandonChatPersistenceDraft();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    abandonChatPersistenceDraft();
  });

  it("persists completed messages immediately when not streaming", () => {
    const messages = [userMessage("u1", "Hello")];

    void chatPersistence.setItem(CHAT_ID, messages);

    expect(chatPersistence.getItem(CHAT_ID)).toEqual(messages);
  });

  it("buffers streaming updates and only writes on flush", () => {
    const stable = [userMessage("u1", "Hello")];
    void chatPersistence.setItem(CHAT_ID, stable);

    setChatPersistenceStreaming(true);
    void chatPersistence.setItem(CHAT_ID, [...stable, assistantMessage("a1", "Partial reply")]);

    expect(chatPersistence.getItem(CHAT_ID)).toEqual(stable);

    flushChatPersistence(CHAT_ID);

    expect(chatPersistence.getItem(CHAT_ID)).toEqual([
      ...stable,
      assistantMessage("a1", "Partial reply"),
    ]);
  });

  it("discards buffered drafts when navigation aborts a stream", () => {
    const stable = [userMessage("u1", "Hello")];
    void chatPersistence.setItem(CHAT_ID, stable);

    setChatPersistenceStreaming(true);
    void chatPersistence.setItem(CHAT_ID, [...stable, assistantMessage("a1", "Partial reply")]);

    abandonChatPersistenceDraft();

    expect(chatPersistence.getItem(CHAT_ID)).toEqual(stable);
  });

  it("drops assistant messages with incomplete tool calls on hydrate", () => {
    const corrupt = [
      userMessage("u1", "Hello"),
      {
        id: "a1",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-call" as const,
            id: "tool-1",
            name: "create_entity",
            arguments: '{"name": "Proj',
            state: "input-streaming" as const,
          },
        ],
      },
    ];

    window.localStorage.setItem(`ontology-chat:${CHAT_ID}`, JSON.stringify(corrupt));

    expect(chatPersistence.getItem(CHAT_ID)).toEqual([userMessage("u1", "Hello")]);
  });
});
