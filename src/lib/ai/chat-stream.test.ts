import { describe, expect, it } from "vitest";

import { EventType, type StreamChunk } from "@tanstack/ai";

import { chunkHasVisibleText, collapseAgentRunLifecycle } from "#/lib/ai/chat-stream.ts";

async function collectChunks(stream: AsyncIterable<StreamChunk>) {
  const chunks: Array<StreamChunk> = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return chunks;
}

async function* mockAgentStream(chunks: Array<StreamChunk>) {
  for (const chunk of chunks) {
    yield chunk;
  }
}

function textChunk(delta: string): StreamChunk {
  return {
    type: EventType.TEXT_MESSAGE_CONTENT,
    messageId: "msg-1",
    delta,
    timestamp: 0,
  };
}

function runStarted(runId: string): StreamChunk {
  return {
    type: EventType.RUN_STARTED,
    threadId: "thread-1",
    runId,
    timestamp: 0,
  };
}

function runFinished(runId: string, finishReason: "stop" | "tool_calls"): StreamChunk {
  return {
    type: EventType.RUN_FINISHED,
    threadId: "thread-1",
    runId,
    finishReason,
    timestamp: 0,
  };
}

describe("chat-stream", () => {
  it("detects visible assistant text chunks", () => {
    expect(chunkHasVisibleText(textChunk("Hello"))).toBe(true);
    expect(chunkHasVisibleText(textChunk("   "))).toBe(false);
    expect(chunkHasVisibleText(runFinished("run-1", "stop"))).toBe(false);
  });

  it("collapses intermediate run lifecycle events for tool loops", async () => {
    const runId = "run-shared";

    const chunks = await collectChunks(
      collapseAgentRunLifecycle(
        mockAgentStream([
          runStarted(runId),
          {
            type: EventType.STEP_FINISHED,
            stepId: "step-1",
            stepName: "thinking",
            delta: "thinking",
            timestamp: 0,
          },
          runFinished(runId, "tool_calls"),
          runStarted(runId),
          textChunk("Done"),
          runFinished(runId, "stop"),
        ]),
      ),
    );

    expect(chunks.filter((chunk) => chunk.type === EventType.RUN_STARTED)).toHaveLength(1);
    expect(chunks.filter((chunk) => chunk.type === EventType.RUN_FINISHED)).toHaveLength(1);
    expect(chunks.at(-1)).toMatchObject({ type: EventType.RUN_FINISHED, finishReason: "stop" });
    expect(chunks.some((chunk) => chunk.type === EventType.TEXT_MESSAGE_CONTENT)).toBe(true);
  });
});
