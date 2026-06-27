import {
  chat,
  EventType,
  type ChatMiddleware,
  type ModelMessage,
  type StreamChunk,
} from "@tanstack/ai";
import type { UIMessage } from "@tanstack/ai-client";

import type { createChatAdapter } from "#/lib/ai/index.ts";

export const EMPTY_REPLY_NUDGE =
  "Your previous attempt ended without a user-facing reply. Respond to the user in plain language now.";

export const ONTOLOGY_CHAT_MODEL_OPTIONS = {
  chat_template_kwargs: { clear_thinking: true },
} as const;

const MAX_EMPTY_TEXT_RETRIES = 1;

type OntologyChatAdapter = ReturnType<typeof createChatAdapter>;

export type OntologyChatStreamOptions = {
  adapter: OntologyChatAdapter;
  messages: Array<UIMessage | ModelMessage>;
  tools: NonNullable<Parameters<typeof chat>[0]["tools"]>;
  systemPrompts: Array<string>;
  modelOptions?: typeof ONTOLOGY_CHAT_MODEL_OPTIONS;
  agentLoopStrategy?: NonNullable<Parameters<typeof chat>[0]["agentLoopStrategy"]>;
  middleware?: Array<ChatMiddleware>;
};

export function chunkHasVisibleText(chunk: StreamChunk): boolean {
  if (chunk.type !== EventType.TEXT_MESSAGE_CONTENT) {
    return false;
  }

  const delta = "delta" in chunk && typeof chunk.delta === "string" ? chunk.delta : "";
  const content = "content" in chunk && typeof chunk.content === "string" ? chunk.content : "";

  return `${delta}${content}`.trim().length > 0;
}

/**
 * Agent tool loops emit RUN_STARTED/RUN_FINISHED per model call, but reuse the
 * same runId. The chat client finalizes the stream on the first RUN_FINISHED,
 * which makes multi-step turns look "done" after the first reasoning pass.
 * Collapse to one lifecycle pair per HTTP stream (first start, last finish).
 */
export async function* collapseAgentRunLifecycle(
  stream: AsyncIterable<StreamChunk>,
): AsyncGenerator<StreamChunk> {
  let sawRunStarted = false;
  let pendingRunFinished: StreamChunk | null = null;

  for await (const chunk of stream) {
    if (chunk.type === EventType.RUN_STARTED) {
      if (!sawRunStarted) {
        sawRunStarted = true;
        yield chunk;
      }
      continue;
    }

    if (chunk.type === EventType.RUN_FINISHED) {
      pendingRunFinished = chunk;
      continue;
    }

    yield chunk;
  }

  if (pendingRunFinished) {
    yield pendingRunFinished;
  }
}

export function streamOntologyChat(
  options: OntologyChatStreamOptions,
): AsyncGenerator<StreamChunk, void, unknown> {
  return streamOntologyChatWithRetry(options);
}

async function* streamOntologyChatWithRetry(
  options: OntologyChatStreamOptions,
): AsyncGenerator<StreamChunk, void, unknown> {
  let messages: Array<UIMessage | ModelMessage> = options.messages;
  let systemPrompts = options.systemPrompts;

  for (let attempt = 0; attempt <= MAX_EMPTY_TEXT_RETRIES; attempt++) {
    let sawVisibleText = false;
    let latestMessages = messages;

    const trackingMiddleware: ChatMiddleware = {
      name: "ontology-chat-track-messages",
      onConfig: (_ctx, config) => {
        latestMessages = config.messages;
        return config;
      },
    };

    const stream = chat({
      adapter: options.adapter,
      stream: true,
      messages,
      tools: options.tools,
      systemPrompts,
      modelOptions: options.modelOptions,
      agentLoopStrategy: options.agentLoopStrategy,
      middleware: [...(options.middleware ?? []), trackingMiddleware],
    }) as AsyncIterable<StreamChunk>;

    for await (const chunk of collapseAgentRunLifecycle(stream)) {
      if (chunkHasVisibleText(chunk)) {
        sawVisibleText = true;
      }
      yield chunk;
    }

    if (sawVisibleText || attempt === MAX_EMPTY_TEXT_RETRIES) {
      return;
    }

    messages = latestMessages;
    systemPrompts = [...systemPrompts, EMPTY_REPLY_NUDGE];
  }
}
