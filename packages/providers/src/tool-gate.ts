import { setTimeout } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import { AiError, foreignToolError, toAiError } from "./errors.ts";
import type { ToolCallState, ToolCallStore } from "./tool-calls.ts";
import type { AgentTool, SessionEvent, ToolOutcome } from "./types.ts";

/** A call as the vendor's program passes it on. */
export type VendorCall = { id: string | undefined; name: string; args: unknown };

export type ToolResult = { text: string; isError: boolean };

type OpenCall = {
  id: string;
  tool: AgentTool;
  args: unknown;
  /** What runs: `args` after validation. */
  input: unknown;
  approval: PromiseWithResolvers<boolean>;
  /** Set as soon as the tool is done, also when that could not be saved. */
  result?: ToolResult;
};
type Opened = { call: OpenCall } | { refused: string };

/** Both vendors move larger results to a file, which the agent has no tool to read. */
const MAX_RESULT_BYTES = 38_000;

const DECLINED = "The user declined this call.";

/**
 * The only way to run a tool, for one turn of a session.
 *
 * Every handler that we give to a vendor's SDK ends in `run()`. That asks the
 * user itself when the tool needs it, so nothing depends on the SDK asking
 * first. It runs the input that was recorded and shown to the user, once.
 */
export class ToolGate {
  private readonly tools: ReadonlyMap<string, AgentTool>;
  private readonly calls = new Map<string, { vendorCall: VendorCall; opened: Promise<Opened> }>();
  private readonly unstarted = new Map<string, OpenCall>();
  private readonly running = new Set<OpenCall>();
  /** Everything that is going on in this gate. */
  private readonly busy = new Set<Promise<unknown>>();
  private readonly options: {
    vendor: string;
    sessionId: string;
    store: ToolCallStore;
    emit: (event: SessionEvent) => void;
    signal: AbortSignal;
    /** Ends the turn with this error. */
    block: (error: AiError) => void;
    /** How long a turn that ended waits for a tool that ignores its signal, and for the store. */
    stopLimitMs?: number;
  };

  constructor(options: ToolGate["options"] & { tools: readonly AgentTool[] }) {
    this.options = options;
    this.tools = new Map(options.tools.map((tool) => [tool.name, tool]));
  }

  /** Waits until the call may run. For an SDK that asks before it calls the handler. */
  authorize(vendorCall: VendorCall): Promise<{ allowed: true } | { refused: string }> {
    return this.track(async () => {
      const opened = await this.open(vendorCall);
      if ("refused" in opened) {
        return opened;
      }
      return (await this.waitForApproval(opened.call)) ? { allowed: true } : { refused: DECLINED };
    });
  }

  run(vendorCall: VendorCall): Promise<ToolResult> {
    return this.track(async () => {
      const opened = await this.open(vendorCall);
      if ("refused" in opened) {
        return { text: opened.refused, isError: true };
      }
      const { call } = opened;
      if (!(await this.waitForApproval(call))) {
        return { text: DECLINED, isError: true };
      }

      const started = await this.move(call.id, "ready", "running");
      // The turn can end while the store is working.
      if (this.hasEnded()) {
        if (started) {
          await this.finish(call, "running", "cancelled");
        }
        this.options.signal.throwIfAborted();
      }
      if (!started) {
        return { text: "This call already ran. It was not run again.", isError: true };
      }

      this.unstarted.delete(call.id);
      this.running.add(call);
      this.options.emit({ type: "tool-running", id: call.id });
      const result = await execute(call, this.options.signal);
      call.result = result;
      // The tool did its work, so the model must hear that, whatever the store does. close() saves
      // and reports what stays in `running`.
      await this.saveResult(call, result).then(
        () => this.running.delete(call),
        () => {},
      );
      return result;
    });
  }

  decide(callId: string, approved: boolean): Promise<void> {
    return this.track(async () => {
      const refused = new AiError("approval-refused", "This call is not waiting for approval.");
      const call = this.unstarted.get(callId);
      if (!call || this.hasEnded()) {
        throw refused;
      }

      if (!approved) {
        if (!(await this.finish(call, "waiting", "denied"))) {
          throw refused;
        }
        this.unstarted.delete(callId);
      } else if (!(await this.move(callId, "waiting", "ready"))) {
        throw refused;
      } else if (this.hasEnded()) {
        // The turn ended while the store was working, so this will not run any more.
        await this.finish(call, "ready", "cancelled");
        throw refused;
      }
      call.approval.resolve(approved);
    });
  }

  /**
   * Call after `signal` aborted. Cancels the calls that did not start, and waits for the ones that
   * did, so that nothing of this turn happens later.
   */
  async close(): Promise<void> {
    const calls = [...this.unstarted.values()];
    for (const { approval } of calls) {
      approval.resolve(false);
    }
    const [cancelled] = await Promise.all([
      this.settleInTime(
        calls.map(
          async (call) =>
            (await this.finish(call, "waiting", "cancelled")) ||
            (await this.finish(call, "ready", "cancelled")),
        ),
      ),
      this.settleInTime([...this.busy]),
    ]);

    const saved = await this.settleInTime(
      [...this.running].map((call) =>
        this.saveResult(
          call,
          call.result ?? {
            text: "The tool did not stop in time. It may still take effect.",
            isError: true,
          },
        ),
      ),
    );

    if (!cancelled || !saved) {
      throw new AiError("failed", "The outcome of a tool call could not be saved in time.");
    }
    const error = [...cancelled, ...saved].find((result) => result.status === "rejected");
    if (error) {
      throw toAiError(error.reason);
    }
  }

  /** Nothing when it takes longer than the limit. */
  private async settleInTime(work: ReadonlyArray<Promise<unknown>>) {
    const timeout = new AbortController();
    try {
      return await Promise.race([
        Promise.allSettled(work),
        setTimeout(this.options.stopLimitMs ?? 10_000, undefined, { signal: timeout.signal }),
      ]);
    } finally {
      timeout.abort();
    }
  }

  private saveResult(call: OpenCall, { text, isError }: ToolResult) {
    return this.finish(call, "running", isError ? "failed" : "finished", text);
  }

  private hasEnded() {
    return this.options.signal.aborted;
  }

  /** False when the user declined. Throws when the turn ended. */
  private async waitForApproval(call: OpenCall): Promise<boolean> {
    const approved = await call.approval.promise;
    this.options.signal.throwIfAborted();
    return approved;
  }

  /** Reports the outcome, unless the call got another one before. */
  private async finish(
    { id }: OpenCall,
    from: ToolCallState,
    outcome: ToolOutcome,
    result?: string,
  ): Promise<boolean> {
    const moved = await this.move(id, from, outcome, result);
    if (moved) {
      this.options.emit({
        type: "tool-finished",
        id,
        outcome,
        ...(result === undefined ? {} : { result }),
      });
    }
    return moved;
  }

  private track<T>(work: () => Promise<T>): Promise<T> {
    const running = work();
    this.busy.add(running);
    const forget = () => this.busy.delete(running);
    running.then(forget, forget);
    return running;
  }

  /** Records the call the first time it is seen, and holds later mentions of it to that record. */
  private open(vendorCall: VendorCall): Promise<Opened> {
    this.options.signal.throwIfAborted();
    const { id, name, args } = vendorCall;
    const tool = this.tools.get(name);
    if (!tool) {
      return this.block(foreignToolError(this.options.vendor, name));
    }
    if (!id) {
      return this.block(new AiError("containment", `A call to ${name} came without an id.`));
    }

    const known = this.calls.get(id);
    if (known) {
      return known.vendorCall.name === name && isDeepStrictEqual(known.vendorCall.args, args)
        ? known.opened
        : this.block(
            new AiError("containment", `A call to ${name} was changed after it was made.`),
          );
    }

    const opened = this.record(id, tool, args);
    this.calls.set(id, { vendorCall: { id, name, args: structuredClone(args) }, opened });
    return opened;
  }

  private async record(id: string, tool: AgentTool, args: unknown): Promise<Opened> {
    const result = tool.inputSchema["~standard"].validate(args);
    const parsed = result instanceof Promise ? await result : result;
    if (parsed.issues) {
      return { refused: `Invalid input: ${JSON.stringify(parsed.issues, null, 2)}` };
    }

    const { store, sessionId, emit, signal } = this.options;
    const { name, needsApproval } = tool;
    // Nobody else gets this copy, so what runs stays what was recorded and shown.
    const input = structuredClone(parsed.value);
    const state = needsApproval ? "waiting" : "ready";
    if (!(await store.add({ sessionId, callId: id, name, input: structuredClone(input), state }))) {
      return { refused: "This call was already made. Check whether it took effect." };
    }
    if (signal.aborted) {
      await this.move(id, state, "cancelled");
      signal.throwIfAborted();
    }

    const approval = Promise.withResolvers<boolean>();
    const call: OpenCall = { id, tool, args, input, approval };
    this.unstarted.set(id, call);
    if (!needsApproval) {
      call.approval.resolve(true);
    }
    emit({ type: "tool-call", id, name, input: structuredClone(input), needsApproval });
    return { call };
  }

  private move(callId: string, from: ToolCallState, to: ToolCallState, result?: string) {
    const { store, sessionId } = this.options;
    return store.move({ sessionId, callId }, from, to, result);
  }

  private block(error: AiError): Promise<never> {
    this.options.block(error);
    return Promise.reject(error);
  }
}

async function execute({ id, tool, input }: OpenCall, signal: AbortSignal): Promise<ToolResult> {
  try {
    const result = await tool.execute(input, { callId: id, signal });
    return { text: limit(JSON.stringify(result ?? null)), isError: false };
  } catch (error) {
    return { text: error instanceof Error ? error.message : "The tool failed.", isError: true };
  }
}

function limit(result: string): string {
  const bytes = Buffer.from(result);
  if (bytes.byteLength <= MAX_RESULT_BYTES) {
    return result;
  }
  return `${bytes.subarray(0, MAX_RESULT_BYTES).toString()}\n[Result cut off here: it was too long. Ask for fewer rows or use filters.]`;
}
