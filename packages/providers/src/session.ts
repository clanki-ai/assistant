import type * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import {
  type AiError,
  CallNotWaiting,
  type ContainmentBroken,
  type ProviderUnavailable,
  SessionBusy,
  toAiError,
} from "./errors.ts";
import { runUntil } from "./run-until.ts";
import { createToolGate, type ToolGate, type ToolResult, type VendorCall } from "./tool-gate.ts";
import type { AgentSession, SessionEvent, SessionOptions, UserMessage } from "./types.ts";

/** Ends the work with this error, whatever the vendor's program does next. */
export type Block = (error: ContainmentBroken | ProviderUnavailable) => void;

/** The gate for the SDKs, which call it from promises. */
type TurnGate = {
  authorize: (call: VendorCall) => Promise<{ allowed: true } | { refused: string }>;
  run: (call: VendorCall) => Promise<ToolResult>;
};

/** What a vendor's adapter gets to run one turn. */
export type Turn = {
  message: UserMessage;
  /** Fail with `SessionLost` when the vendor does not have the conversation. */
  mustExist: boolean;
  gate: TurnGate;
  /** Aborts when the turn ends for any reason, just before the adapter is interrupted. */
  signal: AbortSignal;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
  block: Block;
};

/** Interruption ends the vendor's run and process, and waits for that, but not forever. */
export type RunTurn = (turn: Turn) => Effect.Effect<void, AiError>;

type RunningTurn = { gate: ToolGate; stop: Effect.Effect<undefined> };

/** Everything about a session that does not depend on the vendor. */
export function createSession({
  id,
  vendor,
  options,
  exists,
  runTurn,
}: {
  id: string;
  vendor: string;
  options: Pick<SessionOptions, "tools" | "toolCalls" | "mustExist">;
  /** Whether the vendor has the conversation. */
  exists: Effect.Effect<boolean, AiError>;
  runTurn: RunTurn;
}): AgentSession {
  let isSaved = options.mustExist ?? false;
  let running: RunningTurn | undefined;

  const start = Effect.fnUntraced(function* (message: UserMessage) {
    const events = yield* Queue.unbounded<SessionEvent, AiError | Cause.Done>();
    const over = yield* Deferred.make<undefined>();
    /** Why the turn ended before the vendor was done: with an error, or because of `stop`. */
    const ended = yield* Deferred.make<{ stopped: boolean }, AiError>();
    const controller = new AbortController();
    const { signal } = controller;

    /** Only the first reason counts. */
    const end = (reason: Exit.Exit<{ stopped: boolean }, AiError>) => {
      Deferred.doneUnsafe(ended, reason);
      controller.abort();
    };
    const block = (error: AiError) => end(Exit.fail(error));
    const emit = (event: SessionEvent) => {
      Queue.offerUnsafe(events, event);
    };
    const gate = createToolGate({
      vendor,
      sessionId: id,
      tools: options.tools,
      store: options.toolCalls,
      emit,
      signal,
      block,
    });
    const runPromise = Effect.runPromiseWith(yield* Effect.context());
    const stop = Effect.suspend(() => {
      end(Exit.succeed({ stopped: true }));
      return Deferred.await(over);
    });

    const work = Effect.gen(function* () {
      // At the same time as the vendor's program ends, which may wait for an answer of the gate.
      const closing = yield* Deferred.await(ended).pipe(
        Effect.exit,
        // `end` resumes this before it aborts `signal`, which has to come first.
        Effect.andThen(Effect.yieldNow),
        Effect.andThen(gate.close),
        Effect.catchDefect((error) => Effect.fail(toAiError(error))),
        Effect.forkChild({ uninterruptible: true }),
      );
      const outcome = yield* Effect.suspend(() =>
        runTurn({
          message,
          mustExist: isSaved,
          gate: {
            authorize: (call) => runPromise(gate.authorize(call)),
            run: (call) => runPromise(gate.run(call)),
          },
          signal,
          block,
          onText: (delta) => emit({ type: "text", delta }),
          onReasoning: (delta) => emit({ type: "reasoning", delta }),
        }),
      ).pipe(Effect.as({ stopped: false }), (run) => runUntil(ended, run), Effect.exit);
      // Also after a normal end: from here on, the gate runs nothing for this turn.
      end(outcome);
      const closed = yield* Fiber.await(closing);
      // Also after a turn that was stopped, which can be saved as well.
      if (!isSaved) {
        const found = yield* Effect.exit(exists);
        isSaved = Exit.isSuccess(found) && found.value;
      }
      running = undefined;

      // A call whose outcome could not be saved counts for more.
      const result = yield* Effect.exit(Effect.andThen(closed, outcome));
      if (Exit.isFailure(result)) {
        Queue.failCauseUnsafe(events, result.cause);
      } else {
        emit({ type: "done", stopped: result.value.stopped });
        Queue.endUnsafe(events);
      }
    }).pipe(
      // Whatever goes wrong above, the reader and the next message must not wait forever.
      Effect.onError((cause) =>
        Effect.sync(() => {
          running = undefined;
          Queue.failCauseUnsafe(events, cause);
        }),
      ),
      Effect.ensuring(Deferred.succeed(over, undefined)),
    );

    if (running) {
      return yield* Effect.fail(new SessionBusy());
    }
    running = { gate, stop };
    // Ends by itself, and `stop` waits for that.
    yield* Effect.forkDetach(work, { uninterruptible: true });
    return { events: Stream.fromQueue(events), stop };
  });

  return {
    id,
    get isSaved() {
      return isSaved;
    },
    send: (message) =>
      Effect.acquireRelease(start(message), ({ stop }) => stop).pipe(
        Effect.map(({ events }) => events),
      ),
    decide: Effect.fnUntraced(function* (callId, approved) {
      const { gate } = running ?? (yield* Effect.fail(new CallNotWaiting()));
      yield* gate.decide(callId, approved);
    }),
    stop: Effect.suspend(() => Effect.asVoid(running?.stop ?? Effect.void)),
  };
}
