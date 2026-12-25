import { ReadableStream } from "node:stream/web";

import { AiError, toAiError } from "./errors.ts";
import { ToolGate } from "./tool-gate.ts";
import type { AgentSession, SessionEvent, SessionOptions, UserMessage } from "./types.ts";

/** What a vendor's adapter gets to run one turn. */
export type Turn = {
  message: UserMessage;
  /** Fail with `session-lost` when the vendor does not have the conversation. */
  mustExist: boolean;
  gate: ToolGate;
  /** Aborts when the user stops the turn, and when the agent breaks the rules. */
  signal: AbortSignal;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
  /** Ends the turn with this error, whatever the vendor's program does next. */
  block: (error: AiError) => void;
};

/** Settles once the vendor's run and process are over. */
export type RunTurn = (turn: Turn) => Promise<void>;

type RunningTurn = { gate: ToolGate; controller: AbortController; ended: Promise<void> };

/** Everything about a session that does not depend on the vendor. */
export class Session implements AgentSession {
  readonly id: string;
  private readonly vendor: string;
  private readonly options: Pick<SessionOptions, "tools" | "toolCalls">;
  private readonly runTurn: RunTurn;
  private readonly exists: () => Promise<boolean>;
  private saved: boolean;
  private turn: RunningTurn | undefined;

  constructor(options: {
    id: string;
    vendor: string;
    options: Pick<SessionOptions, "tools" | "toolCalls" | "mustExist">;
    /** Whether the vendor has the conversation. */
    exists: () => Promise<boolean>;
    runTurn: RunTurn;
  }) {
    this.id = options.id;
    this.vendor = options.vendor;
    this.options = options.options;
    this.runTurn = options.runTurn;
    this.exists = options.exists;
    this.saved = options.options.mustExist ?? false;
  }

  get isSaved() {
    return this.saved;
  }

  send(message: UserMessage): AsyncIterable<SessionEvent> {
    if (this.turn) {
      throw new AiError("busy", "The assistant is still working on the previous message.");
    }

    return new ReadableStream<SessionEvent>({
      start: (stream) => {
        this.start(message, stream);
      },
      cancel: () => this.stop(),
    });
  }

  async decide(callId: string, approved: boolean): Promise<void> {
    if (!this.turn) {
      throw new AiError("approval-refused", "This call is not waiting for approval.");
    }
    await this.turn.gate.decide(callId, approved);
  }

  async stop(): Promise<void> {
    const { turn } = this;
    turn?.controller.abort();
    await turn?.ended;
  }

  private start(
    message: UserMessage,
    stream: { enqueue: (event: SessionEvent) => void; close: () => void },
  ) {
    const controller = new AbortController();
    const { signal } = controller;
    const block = (error: AiError) => controller.abort(error);
    const emit = (event: SessionEvent) => {
      try {
        stream.enqueue(event);
      } catch {
        // The reader left.
      }
    };
    const gate = new ToolGate({
      vendor: this.vendor,
      sessionId: this.id,
      tools: this.options.tools,
      store: this.options.toolCalls,
      emit,
      signal,
      block,
    });

    const run = async (): Promise<SessionEvent> => {
      try {
        await this.runTurn({
          message,
          mustExist: this.saved,
          gate,
          signal,
          block,
          onText: (delta) => emit({ type: "text", delta }),
          onReasoning: (delta) => emit({ type: "reasoning", delta }),
        });
        signal.throwIfAborted();
        return { type: "done", stopped: false };
      } catch (error) {
        // A violation counts for more than the error that ending the run led to.
        if (!signal.aborted) {
          return { type: "error", error: toAiError(error) };
        }
        return signal.reason instanceof AiError
          ? { type: "error", error: signal.reason }
          : { type: "done", stopped: true };
      }
    };

    // The vendor's program may wait for an answer that will not come any more.
    const closed = new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => void gate.close().then(resolve, reject), {
        once: true,
      });
    });
    // Handled in finish(), which may still be waiting for the run at that time.
    closed.catch(() => {});
    const finish = async () => {
      let last = await run();
      // Also after a normal end: from here on, the gate runs nothing for this turn.
      controller.abort();
      try {
        await closed;
      } catch (error) {
        last = { type: "error", error: toAiError(error) };
      }
      // Also after a turn that was stopped, which can be saved as well.
      this.saved ||= await this.exists().catch(() => false);
      this.turn = undefined;
      emit(last);
      try {
        stream.close();
      } catch {
        // The reader left.
      }
    };
    this.turn = { gate, controller, ended: Promise.resolve() };
    this.turn.ended = finish();
  }
}
