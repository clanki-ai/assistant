import {
  convertSchemaToJsonSchema,
  EventType,
  type ModelMessage,
  type StreamChunk,
  type TextOptions,
  type Tool,
} from "@tanstack/ai";
import {
  BaseTextAdapter,
  type StructuredOutputOptions,
  type StructuredOutputResult,
} from "@tanstack/ai/adapters";

import { AgentTurn, type AgentTool, type RunAgent, type ToolCallEvent } from "./agent-turn.ts";
import { buildAgentPrompt } from "./transcript.ts";

const STRUCTURED_OUTPUT_TIMEOUT_MS = 5 * 60_000;

type AgentOptions = Record<string, unknown>;

function toAgentTool(tool: Tool): AgentTool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: convertSchemaToJsonSchema(tool.inputSchema) ?? { type: "object", properties: {} },
  };
}

/** Results of the tool calls in the last step, which follow it in the history. */
function trailingToolResults(messages: Array<ModelMessage>): Map<string, string> {
  const results = new Map<string, string>();
  for (const message of messages.slice(messages.findLastIndex(({ role }) => role !== "tool") + 1)) {
    if (message.toolCallId) {
      results.set(
        message.toolCallId,
        typeof message.content === "string" ? message.content : JSON.stringify(message.content),
      );
    }
  }
  return results;
}

/**
 * Presents a vendor's agent as a plain model, so `chat()` keeps running the
 * loop. The agent never runs a tool itself. A tool call pauses the agent and
 * goes to `chat()`, which runs it or first asks the user for approval.
 */
export class AgentAdapter extends BaseTextAdapter<
  string,
  AgentOptions,
  readonly ["text", "image"],
  {
    text: unknown;
    image: unknown;
    audio: unknown;
    video: unknown;
    document: unknown;
  }
> {
  readonly name: string;
  private readonly run: RunAgent;
  private turn: AgentTurn | undefined;

  constructor(options: { name: string; model: string; run: RunAgent }) {
    super({}, options.model);
    this.name = options.name;
    this.run = options.run;
  }

  async *chatStream(options: TextOptions<AgentOptions>): AsyncIterable<StreamChunk> {
    const base = { model: this.model, timestamp: Date.now() };
    const runId = options.runId ?? this.generateId();
    const threadId = options.threadId ?? this.generateId();
    const messageId = this.generateId();
    const reasoningId = this.generateId();
    const signal = options.abortController?.signal ?? options.request?.signal ?? undefined;

    let open: "text" | "reasoning" | undefined;
    let textStarted = false;
    let reasoningStarted = false;
    let turn: AgentTurn | undefined;
    let suspended = false;

    const switchTo = function* (next: "text" | "reasoning" | undefined): Iterable<StreamChunk> {
      if (open === next) {
        return;
      }
      open = next;
      if (next === "text" && !textStarted) {
        textStarted = true;
        yield { ...base, type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" };
      }
      if (next === "reasoning" && !reasoningStarted) {
        reasoningStarted = true;
        yield { ...base, type: EventType.REASONING_START, messageId: reasoningId };
        yield {
          ...base,
          type: EventType.REASONING_MESSAGE_START,
          messageId: reasoningId,
          role: "reasoning",
        };
      }
    };
    const endMessages = function* (): Iterable<StreamChunk> {
      if (reasoningStarted) {
        yield { ...base, type: EventType.REASONING_MESSAGE_END, messageId: reasoningId };
        yield { ...base, type: EventType.REASONING_END, messageId: reasoningId };
      }
      if (textStarted) {
        yield { ...base, type: EventType.TEXT_MESSAGE_END, messageId };
      }
    };

    try {
      yield { ...base, type: EventType.RUN_STARTED, runId, threadId };
      turn = this.resumeTurn(options) ?? this.startTurn(options, signal);

      for (;;) {
        const event = await turn.next();

        if (event.type === "text") {
          yield* switchTo("text");
          yield {
            ...base,
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId,
            delta: event.delta,
          };
          continue;
        }

        if (event.type === "reasoning") {
          yield* switchTo("reasoning");
          yield {
            ...base,
            type: EventType.REASONING_MESSAGE_CONTENT,
            messageId: reasoningId,
            delta: event.delta,
          };
          continue;
        }

        if (event.type === "error") {
          throw event.error;
        }

        yield* endMessages();

        if (event.type === "done") {
          yield {
            ...base,
            type: EventType.RUN_FINISHED,
            runId,
            threadId,
            finishReason: "stop",
            ...(event.result.usage ? { usage: event.result.usage } : {}),
          };
          return;
        }

        let endsRequest = false;
        for (let call: ToolCallEvent | undefined = event; call; call = turn.nextQueuedToolCall()) {
          const { id, name, args } = call;
          const tool = options.tools?.find((candidate) => candidate.name === name);
          endsRequest ||= !tool?.execute || tool.needsApproval === true;

          yield {
            ...base,
            type: EventType.TOOL_CALL_START,
            toolCallId: id,
            toolCallName: name,
            toolName: name,
          };
          yield {
            ...base,
            type: EventType.TOOL_CALL_ARGS,
            toolCallId: id,
            delta: JSON.stringify(args),
          };
          yield { ...base, type: EventType.TOOL_CALL_END, toolCallId: id };
        }

        // An approval comes back in a later request, which continues from the history.
        if (!endsRequest) {
          turn.suspend();
          suspended = true;
        }
        yield {
          ...base,
          type: EventType.RUN_FINISHED,
          runId,
          threadId,
          finishReason: "tool_calls",
        };
        return;
      }
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      options.logger.errors(`${this.name}.chatStream failed`, { error });
      const message = error instanceof Error ? error.message : `${this.name} failed`;
      yield { ...base, type: EventType.RUN_ERROR, message, error: { message } };
    } finally {
      if (!suspended) {
        turn?.close();
      }
    }
  }

  async structuredOutput({
    chatOptions,
    outputSchema,
  }: StructuredOutputOptions<AgentOptions>): Promise<StructuredOutputResult> {
    const timeout = AbortSignal.timeout(STRUCTURED_OUTPUT_TIMEOUT_MS);
    const caller = chatOptions.abortController?.signal ?? chatOptions.request?.signal;

    const result = await this.run({
      prompt: buildAgentPrompt(chatOptions),
      tools: [],
      callTool: () => Promise.reject(new Error("This step has no tools")),
      onText: () => {},
      onReasoning: () => {},
      outputSchema: { ...outputSchema },
      signal: caller ? AbortSignal.any([caller, timeout]) : timeout,
    });

    return { data: result.structuredOutput, rawText: result.text, usage: result.usage };
  }

  private startTurn(options: TextOptions<AgentOptions>, signal: AbortSignal | undefined) {
    this.turn = new AgentTurn(
      this.run,
      { prompt: buildAgentPrompt(options), tools: (options.tools ?? []).map(toAgentTool) },
      signal,
    );
    return this.turn;
  }

  private resumeTurn(options: TextOptions<AgentOptions>) {
    return this.turn?.resume(trailingToolResults(options.messages)) ? this.turn : undefined;
  }
}
