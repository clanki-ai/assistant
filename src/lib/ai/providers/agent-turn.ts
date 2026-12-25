import type { TokenUsage } from "@tanstack/ai";

import type { AgentPrompt } from "./transcript.ts";

export type AgentTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type AgentRunInput = {
  prompt: AgentPrompt;
  /** The only tools the agent may have. */
  tools: Array<AgentTool>;
  /** Asks the app to run a tool. Settles once the app has run it, after any approval. */
  callTool: (name: string, args: unknown) => Promise<string>;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
  outputSchema?: Record<string, unknown>;
  signal: AbortSignal;
};

export type AgentRunResult = { text: string; structuredOutput?: unknown; usage?: TokenUsage };

/** Runs one turn of a vendor's agent. This is all a provider has to implement. */
export type RunAgent = (input: AgentRunInput) => Promise<AgentRunResult>;

export type ToolCallEvent = { type: "tool-call"; id: string; name: string; args: unknown };

export type AgentTurnEvent =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string }
  | ToolCallEvent
  | { type: "done"; result: AgentRunResult }
  | { type: "error"; error: unknown };

/** Tools take milliseconds, so a turn left waiting this long has been abandoned. */
const SUSPENDED_TURN_TIMEOUT_MS = 60_000;

/** A running agent turn, which pauses at each tool call until the app supplies the result. */
export class AgentTurn {
  private readonly events: Array<AgentTurnEvent> = [];
  private readonly pendingCalls = new Map<string, PromiseWithResolvers<string>>();
  private readonly controller = new AbortController();
  private wake: (() => void) | undefined;
  private suspendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    run: RunAgent,
    input: Pick<AgentRunInput, "prompt" | "tools" | "outputSchema">,
    signal: AbortSignal | undefined,
  ) {
    const abort = () => this.close();
    if (signal?.aborted) {
      abort();
    }
    signal?.addEventListener("abort", abort, { once: true });

    run({
      ...input,
      signal: this.controller.signal,
      onText: (delta) => this.push({ type: "text", delta }),
      onReasoning: (delta) => this.push({ type: "reasoning", delta }),
      callTool: (name, args) => this.callTool(name, args),
    })
      .then(
        (result) => this.push({ type: "done", result }),
        (error: unknown) => this.push({ type: "error", error }),
      )
      .finally(() => signal?.removeEventListener("abort", abort));
  }

  get closed() {
    return this.controller.signal.aborted;
  }

  async next(): Promise<AgentTurnEvent> {
    for (;;) {
      const event = this.events.shift();
      if (event) {
        return event;
      }
      if (this.closed) {
        return { type: "error", error: this.controller.signal.reason };
      }
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
  }

  /** The next event, if it is a tool call that is already waiting, such as a parallel one. */
  nextQueuedToolCall(): ToolCallEvent | undefined {
    const event = this.events.at(0);
    if (event?.type !== "tool-call") {
      return undefined;
    }
    this.events.shift();
    return event;
  }

  suspend() {
    this.suspendTimer = setTimeout(() => this.close(), SUSPENDED_TURN_TIMEOUT_MS);
    this.suspendTimer.unref();
  }

  /** Continues with the results of the given calls. False when the turn cannot continue. */
  resume(results: ReadonlyMap<string, string>): boolean {
    clearTimeout(this.suspendTimer);
    if (this.closed || results.size === 0) {
      return false;
    }
    for (const [id, result] of results) {
      this.pendingCalls.get(id)?.resolve(result);
      this.pendingCalls.delete(id);
    }
    return true;
  }

  close() {
    clearTimeout(this.suspendTimer);
    this.controller.abort();
    for (const call of this.pendingCalls.values()) {
      call.reject(this.controller.signal.reason);
    }
    this.pendingCalls.clear();
    this.wake?.();
  }

  private push(event: AgentTurnEvent) {
    this.events.push(event);
    this.wake?.();
  }

  private callTool(name: string, args: unknown): Promise<string> {
    if (this.closed) {
      return Promise.reject(this.controller.signal.reason);
    }

    const id = `call_${crypto.randomUUID()}`;
    const call = Promise.withResolvers<string>();
    this.pendingCalls.set(id, call);
    this.push({ type: "tool-call", id, name, args });
    return call.promise;
  }
}
