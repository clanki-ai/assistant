import { isDeepStrictEqual } from "node:util";

import type { ToolCallStep } from "@clanki/contracts/chats/call-steps";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";

import {
  CallDeclined,
  CallNotWaiting,
  CallRefused,
  ContainmentBroken,
  foreignToolError,
  OutcomeNotSaved,
  TurnEnded,
} from "./errors.ts";
import { fence } from "./outside-content.ts";
import type { ToolCallStore } from "./tool-calls.ts";
import type { AgentTool, SessionEvent, ToolOutcome } from "./types.ts";

export type VendorCall = { id: string | undefined; name: string; args: unknown };

export type ToolResult = { text: string; isError: boolean };

type OpenCall = {
  id: string;
  tool: AgentTool;
  input: unknown;
  approval: Deferred.Deferred<boolean>;
  started: Deferred.Deferred<boolean>;
  /** Set when the tool is done, also when saving that failed. */
  result?: ToolResult;
};
type Opened = Deferred.Deferred<OpenCall, CallRefused | TurnEnded>;

export type ToolGate = {
  readonly authorize: (
    vendorCall: VendorCall,
  ) => Effect.Effect<{ allowed: true } | { refused: string }, ContainmentBroken | TurnEnded>;
  readonly run: (
    vendorCall: VendorCall,
  ) => Effect.Effect<ToolResult, ContainmentBroken | TurnEnded>;
  readonly decide: (callId: string, approved: boolean) => Effect.Effect<void, CallNotWaiting>;
  /** Only after `signal` aborted. */
  readonly close: Effect.Effect<void, OutcomeNotSaved>;
};

/** Both vendors move larger results to a file, which the agent has no tool to read. */
const MAX_RESULT_BYTES = 38_000;

/**
 * The only way to run a tool. It asks the user itself, so nothing depends on the SDK asking first.
 * It runs the input that was recorded and shown, once. Only the wait for the user is interruptible.
 */
export function createToolGate(options: {
  vendor: string;
  sessionId: string;
  tools: readonly AgentTool[];
  store: ToolCallStore<ToolCallStep>;
  emit: (event: SessionEvent) => void;
  signal: AbortSignal;
  block: (error: ContainmentBroken) => void;
  stopLimit?: Duration.Input;
}): ToolGate {
  const { vendor, sessionId, store, emit, signal, stopLimit = "10 seconds" } = options;
  const tools: ReadonlyMap<string, AgentTool> = new Map(
    options.tools.map((tool) => [tool.name, tool]),
  );
  const calls = new Map<string, { vendorCall: VendorCall; opened: Opened }>();
  const unstarted = new Map<string, OpenCall>();
  const running = new Set<OpenCall>();
  const busy = new Set<Deferred.Deferred<void>>();

  const hasEnded = () => signal.aborted;

  const track = <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E> =>
    Effect.suspend(() => {
      const ended: Deferred.Deferred<void> = Deferred.makeUnsafe();
      busy.add(ended);
      return Effect.ensuring(
        work,
        Effect.suspend(() => {
          busy.delete(ended);
          return Deferred.succeed(ended, undefined);
        }),
      );
    });

  const authorize = Effect.fnUntraced(
    function* (vendorCall: VendorCall) {
      yield* waitForApproval(yield* open(vendorCall));
      return { allowed: true as const };
    },
    Effect.catchTag(["CallRefused", "CallDeclined"], ({ message }) =>
      Effect.succeed({ refused: message }),
    ),
    track,
    Effect.uninterruptible,
  );

  const run = Effect.fn("ToolGate.run")(
    function* (vendorCall: VendorCall) {
      const call = yield* open(vendorCall);
      yield* waitForApproval(call);

      const started = yield* move(call.id, "ready", "running");
      // The turn can end while the store is working.
      if (hasEnded()) {
        if (started) {
          yield* finish(call, "running", "cancelled");
        }
        return yield* Effect.fail(new TurnEnded({ cause: signal.reason }));
      }
      if (!started) {
        return yield* Effect.fail(new CallRefused("This call already ran. It was not run again."));
      }

      unstarted.delete(call.id);
      running.add(call);
      yield* Deferred.succeed(call.started, true);
      emit({ type: "tool-running", id: call.id });
      const result = yield* execute(call, signal);
      call.result = result;
      // The model must hear that the tool did its work. `close` saves what stays in `running`.
      const saved = yield* Effect.exit(saveResult(call, result));
      if (Exit.isSuccess(saved)) {
        running.delete(call);
      }
      return result;
    },
    Effect.catchTag("CallRefused", ({ message }) =>
      Effect.succeed({ text: message, isError: true }),
    ),
    Effect.catchTag("CallDeclined", ({ message }) =>
      Effect.succeed({ text: message, isError: false }),
    ),
    track,
    Effect.uninterruptible,
  );

  const decide = Effect.fnUntraced(
    function* (callId: string, approved: boolean) {
      const call = unstarted.get(callId);
      if (!call || hasEnded()) {
        return yield* Effect.fail(new CallNotWaiting());
      }

      if (!approved) {
        if (!(yield* finish(call, "waiting", "denied"))) {
          return yield* Effect.fail(new CallNotWaiting());
        }
        unstarted.delete(callId);
      } else if (!(yield* move(callId, "waiting", "ready"))) {
        return yield* Effect.fail(new CallNotWaiting());
      } else if (hasEnded()) {
        // The turn ended while the store was working.
        yield* finish(call, "ready", "cancelled");
        return yield* Effect.fail(new CallNotWaiting());
      }
      yield* Deferred.succeed(call.approval, approved);
      if (approved && !(yield* Deferred.await(call.started))) {
        return yield* Effect.fail(new CallNotWaiting());
      }
    },
    track,
    Effect.uninterruptible,
  );

  const close = Effect.gen(function* () {
    const waiting = [...unstarted.values()];
    for (const { approval, started } of waiting) {
      yield* Deferred.succeed(approval, false);
      yield* Deferred.succeed(started, false);
    }
    const [cancelled] = yield* Effect.all(
      [
        settleInTime(
          waiting.map((call) =>
            Effect.gen(function* () {
              if (!(yield* finish(call, "waiting", "cancelled"))) {
                yield* finish(call, "ready", "cancelled");
              }
            }),
          ),
        ),
        // What takes longer is still in `running`.
        settleInTime([...busy].map((ended) => Deferred.await(ended))),
      ],
      { concurrency: "unbounded" },
    );

    const saved = yield* settleInTime(
      [...running].map((call) =>
        saveResult(
          call,
          call.result ?? {
            text: "The tool did not stop in time. It may still take effect.",
            isError: true,
          },
        ),
      ),
    );

    if (Option.isNone(cancelled) || Option.isNone(saved)) {
      return yield* Effect.fail(new OutcomeNotSaved());
    }
    const failed = [...cancelled.value, ...saved.value].find((exit) => Exit.isFailure(exit));
    if (failed) {
      return yield* Effect.failCause(failed.cause);
    }
  }).pipe(Effect.uninterruptible);

  const settleInTime = (work: ReadonlyArray<Effect.Effect<unknown>>) =>
    Effect.all(
      work.map((step) => Effect.exit(step)),
      { concurrency: "unbounded" },
    ).pipe(
      // Apart, because a timeout waits for what it interrupts, and nothing can interrupt a query.
      Effect.forkDetach({ startImmediately: true }),
      Effect.flatMap((fiber) => Fiber.join(fiber)),
      Effect.timeoutOption(stopLimit),
    );

  const saveResult = (call: OpenCall, { text, isError }: ToolResult) =>
    finish(call, "running", isError ? "failed" : "finished", text);

  const waitForApproval = Effect.fnUntraced(function* ({ approval }: OpenCall) {
    const approved = yield* Effect.interruptible(Deferred.await(approval));
    if (hasEnded()) {
      return yield* Effect.fail(new TurnEnded({ cause: signal.reason }));
    }
    if (!approved) {
      return yield* Effect.fail(new CallDeclined());
    }
  });

  const finish = Effect.fnUntraced(function* (
    { id }: OpenCall,
    ...step: [...Extract<ToolCallStep, [string, ToolOutcome]>, result?: string]
  ) {
    const moved = yield* move(id, ...step);
    if (moved) {
      emit({ type: "tool-finished", id, outcome: step[1] });
    }
    return moved;
  });

  /** Holds later mentions of a call to the record of the first. */
  const open = Effect.fnUntraced(function* (vendorCall: VendorCall) {
    if (hasEnded()) {
      return yield* Effect.fail(new TurnEnded({ cause: signal.reason }));
    }
    const { id, name, args } = vendorCall;
    const tool = tools.get(name);
    if (!tool) {
      return yield* endTurn(foreignToolError(vendor, name));
    }
    if (!id) {
      return yield* endTurn(new ContainmentBroken(`A call to ${name} came without an id.`));
    }

    const known = calls.get(id);
    if (known) {
      if (known.vendorCall.name !== name || !isDeepStrictEqual(known.vendorCall.args, args)) {
        return yield* endTurn(
          new ContainmentBroken(`A call to ${name} was changed after it was made.`),
        );
      }
      return yield* Deferred.await(known.opened);
    }

    const opened: Opened = Deferred.makeUnsafe();
    // The vendor can still change its own object while the check of the input pauses.
    const ownArgs = structuredClone(args);
    calls.set(id, { vendorCall: { id, name, args: ownArgs }, opened });
    return yield* Effect.onExit(record(id, tool, ownArgs), (exit) => Deferred.done(opened, exit));
  });

  const record = Effect.fnUntraced(function* (id: string, tool: AgentTool, args: unknown) {
    // The check can pause. A promise that is not awaited has no `issues`, so it would allow all.
    const result = tool.inputSchema["~standard"].validate(args);
    const parsed = result instanceof Promise ? yield* Effect.promise(() => result) : result;
    if (parsed.issues) {
      return yield* Effect.fail(
        new CallRefused(`Invalid input: ${JSON.stringify(parsed.issues, null, 2)}`),
      );
    }

    const { name, origin } = tool;
    const shown = { name, ...(origin && { origin }) };
    // Nobody else gets this copy, so what runs stays what was recorded and shown.
    const input = structuredClone(
      tool.prepare
        ? yield* Effect.mapError(
            tool.prepare(parsed.value, signal, id),
            ({ message }) => new CallRefused(message),
          )
        : parsed.value,
    );
    const asks =
      typeof tool.needsApproval === "function"
        ? tool.needsApproval(structuredClone(input))
        : tool.needsApproval;
    const needsApproval = typeof asks === "boolean" ? asks : yield* asks;
    const state = needsApproval ? "waiting" : "ready";
    if (
      !(yield* store.add({ sessionId, callId: id, ...shown, input: structuredClone(input), state }))
    ) {
      return yield* Effect.fail(
        new CallRefused("This call was already made. Check whether it took effect."),
      );
    }

    const approval = yield* Deferred.make<boolean>();
    if (!needsApproval) {
      yield* Deferred.succeed(approval, true);
    }
    if (hasEnded()) {
      yield* move(id, state, "cancelled");
      return yield* Effect.fail(new TurnEnded({ cause: signal.reason }));
    }
    const started = yield* Deferred.make<boolean>();
    const call: OpenCall = { id, tool, input, approval, started };
    unstarted.set(id, call);
    emit({ type: "tool-call", id, ...shown, input: structuredClone(input), needsApproval });
    return call;
  });

  const move = (callId: string, ...step: [...ToolCallStep, result?: string]) =>
    store.move({ sessionId, callId }, ...step);

  const endTurn = (error: ContainmentBroken) =>
    Effect.suspend(() => {
      options.block(error);
      return Effect.fail(error);
    });

  return { authorize, run, decide, close };
}

const execute = (
  { id, tool, input }: OpenCall,
  turnEnd: AbortSignal,
): Effect.Effect<ToolResult> => {
  const describe = (text: string) =>
    limit(text, tool.origin || tool.returnsOutsideContent ? fence : (kept) => kept);
  return Effect.suspend(() => tool.execute(input, turnEnd, id)).pipe(
    Effect.map((result) => ({
      text: describe(typeof result === "string" ? result : JSON.stringify(result ?? null)),
      isError: false,
    })),
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return Effect.succeed({
        text: error instanceof Error ? describe(error.message) : "The tool failed.",
        isError: true,
      });
    }),
  );
};

/** Wraps only what is left of it, so that the cut never takes the end of a fence. */
function limit(result: string, wrap: (kept: string) => string): string {
  const bytes = Buffer.from(result);
  if (bytes.byteLength <= MAX_RESULT_BYTES) {
    return wrap(result);
  }
  return `${wrap(bytes.subarray(0, MAX_RESULT_BYTES).toString())}\n[Result cut off here: it was too long. Ask for less: only the columns you need, and fewer rows.]`;
}
