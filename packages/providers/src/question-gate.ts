import type { QuestionStep } from "@clanki/contracts/chats/call-steps";
import {
  fitsQuestions,
  type Question,
  type QuestionReply,
} from "@clanki/contracts/chats/questions";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

import { AnswerRefused, CallRefused, QuestionNotOpen, TurnEnded } from "./errors.ts";
import type { ToolCallStore } from "./tool-calls.ts";
import type { SessionEvent } from "./types.ts";

/** The name in the record. The vendors have their own names for it. */
const ASK_USER = "ask_user";

export type QuestionGate = {
  readonly ask: (
    id: string,
    questions: readonly Question[],
  ) => Effect.Effect<QuestionReply, CallRefused | TurnEnded>;
  readonly answer: (
    id: string,
    reply: QuestionReply,
  ) => Effect.Effect<void, AnswerRefused | QuestionNotOpen>;
  /** Only after `signal` aborted. Who saves the answer of the AI closes the records as well. */
  readonly close: Effect.Effect<void>;
};

type OpenQuestion = {
  questions: readonly Question[];
  reply: Deferred.Deferred<QuestionReply, TurnEnded>;
};

/** Apart from the gate for tools, so that an answer can never approve a call. */
export function createQuestionGate({
  sessionId,
  store,
  emit,
  signal,
}: {
  sessionId: string;
  store: ToolCallStore<QuestionStep>;
  emit: (event: SessionEvent) => void;
  signal: AbortSignal;
}): QuestionGate {
  const open = new Map<string, OpenQuestion>();
  const hasEnded = () => signal.aborted;
  const turnEnded = () => new TurnEnded({ cause: signal.reason });

  const ask = Effect.fnUntraced(function* (id: string, questions: readonly Question[]) {
    if (hasEnded()) {
      return yield* Effect.fail(turnEnded());
    }
    if (
      !(yield* store.add({
        sessionId,
        callId: id,
        name: ASK_USER,
        input: { questions },
        state: "waiting",
      }))
    ) {
      return yield* Effect.fail(new CallRefused("These questions were already asked."));
    }
    // The turn can end while the store is working.
    if (hasEnded()) {
      return yield* Effect.fail(turnEnded());
    }
    const reply = yield* Deferred.make<QuestionReply, TurnEnded>();
    open.set(id, { questions, reply });
    emit({ type: "question", id, questions });
    return yield* Deferred.await(reply);
  });

  const answer = Effect.fnUntraced(function* (id: string, reply: QuestionReply) {
    const question = open.get(id);
    if (!question) {
      return yield* Effect.fail(new QuestionNotOpen());
    }
    if (!fitsQuestions(reply, question.questions)) {
      return yield* Effect.fail(new AnswerRefused());
    }
    const call = { sessionId, callId: id };
    if (!(yield* store.move(call, "waiting", "finished", JSON.stringify(reply)))) {
      return yield* Effect.fail(new QuestionNotOpen());
    }
    open.delete(id);
    emit({ type: "question-answered", id, reply });
    yield* Deferred.succeed(question.reply, reply);
  }, Effect.uninterruptible);

  const close = Effect.suspend(() => {
    const waiting = [...open.values()];
    open.clear();
    return Effect.forEach(waiting, ({ reply }) => Deferred.fail(reply, turnEnded()), {
      discard: true,
    });
  });

  return { ask, answer, close };
}
