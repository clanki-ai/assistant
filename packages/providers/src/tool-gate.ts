import { isDeepStrictEqual } from "node:util";

import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";

import {
  CallNotWaiting,
  CallRefused,
  ContainmentBroken,
  foreignToolError,
  OutcomeNotSaved,
  TurnEnded,
} from "./errors.ts";
import type { ToolCallState, ToolCallStore } from "./tool-calls.ts";
import type { AgentTool, SessionEvent, ToolOutcome } from "./types.ts";

/** A call as the vendor's program passes it on. */
export type VendorCall = { id: string | undefined; name: string; args: unknown };

export type ToolResult = { text: string; isError: boolean };

type OpenCall = {
  id: string;
  tool: AgentTool;
  /** What runs: the arguments after validation. */
  input: unknown;
  /** Whether the user approved it. False too when the turn ended first. */
  approval: Deferred.Deferred<boolean>;
  /** Whether the tool started. False when the turn ended first. */
  started: Deferred.Deferred<boolean>;
  /** Set as soon as the tool is done, also when that could not be saved. */
  result?: ToolResult;
};
type Opened = Deferred.Deferred<OpenCall, CallRefused | TurnEnded>;

export type ToolGate = {
  /** Waits until the call may run. For an SDK that asks before it calls the handler. */
  readonly authorize: (
    vendorCall: VendorCall,
  ) => Effect.Effect<{ allowed: true } | { refused: string }, ContainmentBroken | TurnEnded>;
  /** Waits until the call may run, and runs it. A call that must not run has an error as result. */
  readonly run: (
    vendorCall: VendorCall,
  ) => Effect.Effect<ToolResult, ContainmentBroken | TurnEnded>;
  readonly decide: (callId: string, approved: boolean) => Effect.Effect<void, CallNotWaiting>;
  /**
   * Run after `signal` aborted. Cancels the calls that did not start, and waits for the ones that
   * did, so that nothing of this turn happens later.
   */
  readonly close: Effect.Effect<void, OutcomeNotSaved>;
};

/** Both vendors move larger results to a file, which the agent has no tool to read. */
const MAX_RESULT_BYTES = 38_000;

const DECLINED = "The user declined this call.";

/**
 * The only way to run a tool, for one turn of a session.
 *
 * Every handler that we give to a vendor's SDK ends in `run()`. That asks the
 * user itself when the tool needs it, so nothing depends on the SDK asking
 * first. It runs the input that was recorded and shown to the user, once.
 *
 * A check that finds something wrong fails, so that nothing after it runs. The
 * steps of a call are uninterruptible, except the wait for the user.
 */
export function createToolGate(options: {
  vendor: string;
  sessionId: string;
  tools: readonly AgentTool[];
  store: ToolCallStore;
  emit: (event: SessionEvent) => void;
  signal: AbortSignal;
  /** Ends the turn with this error. */
  block: (error: ContainmentBroken) => void;
  /** How long a turn that ended waits for a tool that ignores its signal, and for the store. */
  stopLimit?: Duration.Input;
}): ToolGate {
  const { vendor, sessionId, store, emit, signal, stopLimit = "10 seconds" } = options;
  const tools: ReadonlyMap<string, AgentTool> = new Map(
    options.tools.map((tool) => [tool.name, tool]),
  );
  const calls = new Map<string, { vendorCall: VendorCall; opened: Opened }>();
  const unstarted = new Map<string, OpenCall>();
  const running = new Set<OpenCall>();
  /** Everything that is going on in this gate. */
  const busy = new Set<Deferred.Deferred<void>>();

  const hasEnded = () => signal.aborted;

  /** Lets `close` wait for this work. */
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
    Effect.catchTag("CallRefused", ({ message }) => Effect.succeed({ refused: message })),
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
      // The tool did its work, so the model must hear that, whatever the store does. `close` saves
      // and reports what stays in `running`.
      const saved = yield* Effect.exit(saveResult(call, result));
      if (Exit.isSuccess(saved)) {
        running.delete(call);
      }
      return result;
    },
    Effect.catchTag("CallRefused", ({ message }) =>
      Effect.succeed({ text: message, isError: true }),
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
        // The turn ended while the store was working, so this will not run any more.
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

  /** How each of these ended. Nothing when that takes longer than the limit. */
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

  /** Fails unless the user approved this call and the turn still goes on. */
  const waitForApproval = Effect.fnUntraced(function* ({ approval }: OpenCall) {
    const approved = yield* Effect.interruptible(Deferred.await(approval));
    if (hasEnded()) {
      return yield* Effect.fail(new TurnEnded({ cause: signal.reason }));
    }
    if (!approved) {
      return yield* Effect.fail(new CallRefused(DECLINED));
    }
  });

  /** Reports the outcome, unless the call got another one before. */
  const finish = Effect.fnUntraced(function* (
    { id }: OpenCall,
    from: ToolCallState,
    outcome: ToolOutcome,
    result?: string,
  ) {
    const moved = yield* move(id, from, outcome, result);
    if (moved) {
      emit({
        type: "tool-finished",
        id,
        outcome,
        ...(result === undefined ? {} : { result }),
      });
    }
    return moved;
  });

  /** Records the call the first time it is seen, and holds later mentions of it to that record. */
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

    const { name, needsApproval } = tool;
    // Nobody else gets this copy, so what runs stays what was recorded and shown.
    const input = structuredClone(parsed.value);
    const state = needsApproval ? "waiting" : "ready";
    if (
      !(yield* store.add({ sessionId, callId: id, name, input: structuredClone(input), state }))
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
    emit({ type: "tool-call", id, name, input: structuredClone(input), needsApproval });
    return call;
  });

  const move = (callId: string, from: ToolCallState, to: ToolCallState, result?: string) =>
    store.move({ sessionId, callId }, from, to, result);

  const endTurn = (error: ContainmentBroken) =>
    Effect.suspend(() => {
      options.block(error);
      return Effect.fail(error);
    });

  return { authorize, run, decide, close };
}

/** Never fails: the model gets the message of whatever went wrong. */
const execute = ({ id, tool, input }: OpenCall, signal: AbortSignal): Effect.Effect<ToolResult> =>
  Effect.suspend(() => tool.execute(input, { callId: id, signal })).pipe(
    Effect.map((result) => ({ text: limit(JSON.stringify(result ?? null)), isError: false })),
    Effect.catchCause((cause) => {
      const error = Cause.squash(cause);
      return Effect.succeed({
        text: error instanceof Error ? error.message : "The tool failed.",
        isError: true,
      });
    }),
  );

function limit(result: string): string {
  const bytes = Buffer.from(result);
  if (bytes.byteLength <= MAX_RESULT_BYTES) {
    return result;
  }
  return `${bytes.subarray(0, MAX_RESULT_BYTES).toString()}\n[Result cut off here: it was too long. Ask for fewer rows or use filters.]`;
}
