import { chat, StreamProcessor, toolDefinition, type StreamChunk } from "@tanstack/ai";
import { resolveDebugOption } from "@tanstack/ai/adapter-internals";
import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { AgentAdapter } from "./agent-adapter.ts";
import type { AgentRunInput, AgentRunResult, RunAgent } from "./agent-turn.ts";

/** An agent that follows a script, one entry for each session the adapter starts. */
function scriptedAgent(...sessions: Array<(input: AgentRunInput) => Promise<string>>) {
  const inputs: Array<AgentRunInput> = [];
  const run: RunAgent = async (input): Promise<AgentRunResult> => {
    const session = sessions.at(inputs.length);
    inputs.push(input);
    if (!session) {
      throw new Error("The adapter started more sessions than expected");
    }
    return { text: await session(input) };
  };
  return { inputs, run };
}

function createConversation(run: RunAgent) {
  const listRows = vi.fn<() => Promise<{ rows: Array<string> }>>(async () => ({ rows: ["milk"] }));
  const createEntity = vi.fn<() => Promise<{ created: boolean }>>(async () => ({ created: true }));
  const tools = [
    toolDefinition({
      name: "list_rows",
      description: "Lists rows",
      inputSchema: z.object({ entity: z.string() }),
    }).server(listRows),
    toolDefinition({
      name: "create_entity",
      description: "Creates an entity",
      inputSchema: z.object({ name: z.string() }),
      needsApproval: true,
    }).server(createEntity),
  ];
  const processor = new StreamProcessor();
  const chunks: Array<StreamChunk> = [];

  /** One HTTP request: a new adapter, and the messages the browser has. */
  const request = async (abortController = new AbortController()) => {
    processor.prepareAssistantMessage();
    const stream = chat({
      adapter: new AgentAdapter({ name: "test", model: "test-model", run }),
      messages: processor.getMessages(),
      tools,
      systemPrompts: ["Be nice."],
      abortController,
    });
    for await (const chunk of stream) {
      chunks.push(chunk);
      processor.processChunk(chunk);
    }
  };
  const parts = () => processor.getMessages().at(-1)?.parts ?? [];

  return { processor, chunks, request, parts, listRows, createEntity };
}

function approvalOf(conversation: ReturnType<typeof createConversation>) {
  const call = conversation.parts().find((part) => part.type === "tool-call");
  if (!call?.approval) {
    throw new Error("No approval was requested");
  }
  return call.approval;
}

describe("AgentAdapter", () => {
  it("streams reasoning and text into the chat", async () => {
    const { run, inputs } = scriptedAgent(async ({ onReasoning, onText }) => {
      onReasoning("Let me ");
      onReasoning("think");
      onText("Hel");
      onText("lo");
      return "Hello";
    });
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("Hi");

    await conversation.request();

    expect(conversation.parts()).toMatchObject([
      { type: "thinking", content: "Let me think" },
      { type: "text", content: "Hello" },
    ]);
    expect(inputs[0]?.prompt.text).toContain("Be nice.");
    expect(inputs[0]?.prompt.text).toContain('"content":"Hi"');
  });

  it("runs tools through chat() and continues the same agent session with their results", async () => {
    const results: Array<string> = [];
    const { run, inputs } = scriptedAgent(async ({ callTool, onText }) => {
      results.push(
        ...(await Promise.all([
          callTool("list_rows", { entity: "groceries" }),
          callTool("list_rows", { entity: "tasks" }),
        ])),
      );
      onText("Milk.");
      return "Milk.";
    });
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("What do I need?");

    await conversation.request();

    expect(conversation.listRows).toHaveBeenCalledTimes(2);
    expect(results).toEqual(['{"rows":["milk"]}', '{"rows":["milk"]}']);
    expect(inputs).toHaveLength(1);
    expect(conversation.parts().at(-1)).toMatchObject({ type: "text", content: "Milk." });
  });

  it("does not run a tool that needs approval, and stops the agent while the user decides", async () => {
    let settled: unknown;
    const { run, inputs } = scriptedAgent(async ({ callTool }) => {
      settled = await callTool("create_entity", { name: "task" }).catch(() => "refused");
      return "";
    });
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("Track my tasks");

    await conversation.request();

    expect(approvalOf(conversation)).toMatchObject({ needsApproval: true });
    expect(conversation.createEntity).not.toHaveBeenCalled();
    expect(inputs[0]?.signal.aborted).toBe(true);
    expect(settled).toBe("refused");
  });

  it.each([
    { approved: true, calls: 1, result: "created" },
    { approved: false, calls: 0, result: "denied" },
  ])("continues in a new session after approved=$approved", async ({ approved, calls, result }) => {
    const { run, inputs } = scriptedAgent(
      async ({ callTool }) => callTool("create_entity", { name: "task" }).catch(() => ""),
      async ({ onText }) => {
        onText("Done.");
        return "Done.";
      },
    );
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("Track my tasks");
    await conversation.request();

    conversation.processor.addToolApprovalResponse(approvalOf(conversation).id, approved);
    await conversation.request();

    expect(conversation.createEntity).toHaveBeenCalledTimes(calls);
    expect(inputs[1]?.prompt.text).toContain('"name":"create_entity"');
    expect(inputs[1]?.prompt.text).toMatch(new RegExp(`"role":"tool".*${result}`));
    expect(conversation.parts().at(-1)).toMatchObject({ type: "text", content: "Done." });
  });

  it("stops the agent when the chat is stopped", async () => {
    const abortController = new AbortController();
    const { run, inputs } = scriptedAgent(async ({ onText, signal }) => {
      onText("Once upon a time");
      setTimeout(() => abortController.abort(), 0);
      await new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("stopped")));
      });
      return "";
    });
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("Tell me a story");

    await conversation.request(abortController);

    expect(inputs[0]?.signal.aborted).toBe(true);
    expect(conversation.chunks.map(({ type }) => type)).not.toContain("RUN_ERROR");
  });

  it("reports why the agent failed", async () => {
    const { run } = scriptedAgent(async () => {
      throw new Error("Grok is not signed in.");
    });
    const conversation = createConversation(run);
    conversation.processor.addUserMessage("Hi");
    vi.spyOn(console, "error").mockImplementation(() => {});

    await conversation.request();

    expect(conversation.chunks.at(-1)).toMatchObject({
      type: "RUN_ERROR",
      message: "Grok is not signed in.",
    });
  });

  it("asks for structured output without giving the agent tools", async () => {
    const inputs: Array<AgentRunInput> = [];
    const adapter = new AgentAdapter({
      name: "test",
      model: "test-model",
      run: async (input) => {
        inputs.push(input);
        return { text: "{}", structuredOutput: { tracking: "3SABC" } };
      },
    });
    const outputSchema = { type: "object", properties: { tracking: { type: "string" } } };

    const result = await adapter.structuredOutput({
      outputSchema,
      chatOptions: {
        model: adapter.model,
        messages: [{ role: "user", content: "Parcel 3SABC is on its way" }],
        logger: resolveDebugOption(false),
      },
    });

    expect(result.data).toEqual({ tracking: "3SABC" });
    expect(inputs[0]).toMatchObject({ tools: [], outputSchema });
  });
});
