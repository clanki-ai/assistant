import type * as Cause from "effect/Cause";
import type { Question, QuestionReply } from "@clanki/contracts/chats/questions";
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
  QuestionNotOpen,
  SessionBusy,
} from "./errors.ts";
import { createQuestionGate, type QuestionGate } from "./question-gate.ts";
import { runUntil } from "./run-until.ts";
import { createToolGate, type ToolGate, type ToolResult, type VendorCall } from "./tool-gate.ts";
import type { AgentSession, SessionEvent, SessionOptions, UserMessage } from "./types.ts";

export type Block = (error: ContainmentBroken | ProviderUnavailable) => void;

type TurnGate = {
  authorize: (call: VendorCall) => Promise<{ allowed: true } | { refused: string }>;
  run: (call: VendorCall) => Promise<ToolResult>;
};

/** The name in the record. The vendors have their own names for it. */
const WEB_SEARCH = "web_search";

export type WebSearch = { id: string; query: string };
export type SearchResults = { id: string; addresses: string[] };

export type Turn = {
  message: UserMessage;
  /** Fail with `SessionLost` when the vendor does not have the conversation. */
  mustExist: boolean;
  gate: TurnGate;
  onText: (delta: string) => void;
  onReasoning: (delta: string) => void;
  /** Records a search that the vendor runs itself, so nothing here can hold it back. */
  onWebSearch: (search: WebSearch) => Promise<void>;
  /** Records which addresses a search found, if the vendor tells. */
  onSearchResults: (results: SearchResults) => Promise<void>;
  /** Rejects when the turn ends before the user answers. */
  ask: (id: string, questions: readonly Question[]) => Promise<QuestionReply>;
  /** What the model must hear again after a summary, if anything. */
  recall: (() => Promise<string>) | undefined;
  onForgot: () => void;
  block: Block;
};

type RunningTurn = { gate: ToolGate; questions: QuestionGate; stop: Effect.Effect<undefined> };

export function createSession({
  id,
  vendor,
  options,
  exists,
  runTurn,
}: {
  id: string;
  vendor: string;
  options: Pick<SessionOptions, "tools" | "toolCalls" | "mustExist" | "recall">;
  exists: Effect.Effect<boolean, AiError>;
  /** Interruption ends the vendor's run and process, and waits for that, but not forever. */
  runTurn: (turn: Turn) => Effect.Effect<void, AiError>;
}): AgentSession {
  let isSaved = options.mustExist ?? false;
  let running: RunningTurn | undefined;

  const start = Effect.fnUntraced(function* (message: UserMessage) {
    const events = yield* Queue.unbounded<SessionEvent, AiError | Cause.Done>();
    const over = yield* Deferred.make<undefined>();
    const ended = yield* Deferred.make<{ stopped: boolean }, AiError>();
    const controller = new AbortController();
    const { signal } = controller;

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
    const questions = createQuestionGate({
      sessionId: id,
      store: options.toolCalls,
      emit,
      signal,
    });
    const recordSearch = Effect.fnUntraced(function* ({ id: callId, query }: WebSearch) {
      const call = { name: WEB_SEARCH, input: { query } };
      if (yield* options.toolCalls.add({ ...call, sessionId: id, callId, state: "finished" })) {
        emit({ type: "tool-call", ...call, id: callId, needsApproval: false });
        emit({ type: "tool-finished", id: callId, outcome: "finished" });
      }
    });
    const runPromise = Effect.runPromiseWith(yield* Effect.context());
    const { recall } = options;
    const stop = Effect.suspend(() => {
      end(Exit.succeed({ stopped: true }));
      return Deferred.await(over);
    });

    const work = Effect.gen(function* () {
      // While the vendor's program ends, which may wait for an answer of the gate.
      const closing = yield* Deferred.await(ended).pipe(
        Effect.exit,
        // `end` resumes this before it aborts `signal`, which has to come first.
        Effect.andThen(Effect.yieldNow),
        Effect.andThen(Effect.andThen(questions.close, gate.close)),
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
          block,
          onText: (delta) => emit({ type: "text", delta }),
          onReasoning: (delta) => emit({ type: "reasoning", delta }),
          ask: (questionId, asked) => runPromise(questions.ask(questionId, asked)),
          onWebSearch: (search) => runPromise(recordSearch(search)),
          onSearchResults: ({ id: callId, addresses }) =>
            runPromise(options.toolCalls.addSearchResults({ sessionId: id, callId }, addresses)),
          recall: recall && (() => runPromise(recall)),
          onForgot: () => emit({ type: "forgot" }),
        }),
      ).pipe(Effect.as({ stopped: false }), (run) => runUntil(ended, run), Effect.exit);
      // Also after a normal end, so that the gate runs nothing more for this turn.
      end(outcome);
      const closed = yield* Fiber.await(closing);
      // A turn that was stopped can be saved as well.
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
    running = { gate, questions, stop };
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
    answer: Effect.fnUntraced(function* (questionId, reply) {
      const { questions } = running ?? (yield* Effect.fail(new QuestionNotOpen()));
      yield* questions.answer(questionId, reply);
    }),
    stop: Effect.suspend(() => Effect.asVoid(running?.stop ?? Effect.void)),
  };
}
