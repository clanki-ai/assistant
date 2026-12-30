import type { UserMessage } from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";

import { hashNotes } from "#/lib/notes.ts";
import { applyTurnEvent, INTERRUPTED } from "@clanki/contracts/chats/turn-events";

import { isLeftAtQuestion } from "./activity.ts";
import { announceChat, announceWaiting, publish } from "./announce.ts";
import { failure, readAnswer, type TurnEnd } from "./read-answer.ts";
import { report } from "./report-error.ts";
import { type EndedAnswer, saveAnswer } from "./store.ts";
import { givePlaceBack, type Turn, type TurnChat, Turns } from "./turns.ts";

/** A clock that is slightly off must not waste the only retry. */
const RETRY_MARGIN_MS = 60_000;

export const runTurn = Effect.fnUntraced(function* (
  chat: TurnChat,
  turn: Turn,
  message: UserMessage,
) {
  const { id: chatId } = chat;
  const { running, deliveries } = yield* Turns;
  const outcome = yield* readAnswer(chat, turn, message).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        report(new Error("An answer ended unexpectedly.", { cause: Cause.squash(cause) })),
        failure("failed", "Something went wrong during this answer."),
      ),
    ),
  );
  const { end, retryAt } = planRetry(chat, turn, describeStop(turn, outcome));
  const ended: EndedAnswer = { ...applyTurnEvent(turn.answer, end), status: end.status };
  const { notes } = turn.known;
  // The vendor's copy can miss the message or the calls of an answer that ended early.
  const isComplete = ended.status === "done" && turn.endedBy !== "replacement";
  const reported = yield* saveAnswer(chat, ended, {
    isSaved: turn.session.isSaved,
    needsHandover: chat.needsHandover && !isComplete,
    notesHash: notes && isComplete ? hashNotes(notes) : null,
    isReplaced: turn.endedBy === "replacement",
    isBackground: turn.isBackground,
    retryAt,
  }).pipe(Effect.catchCause((cause) => Effect.as(report(Cause.squash(cause)), null)));
  // From here on nobody can replace it, so the check has to follow at once.
  running.delete(chatId);
  if (turn.endedBy === "replacement") {
    publish(turn, end);
  } else {
    yield* givePlaceBack(chat);
    publish(turn, end);
    announceChat(chat);
  }
  // Also when it was replaced only after it had ended by itself.
  if (reported) {
    const { threadId, message: added } = reported;
    yield* announceWaiting(threadId, { type: "message-added", message: added });
  }
  yield* Queue.offer(deliveries, null);
}, Effect.uninterruptible);

/** Only for a task, and once. Not every provider tells when its limit resets. */
function planRetry({ parentId }: TurnChat, turn: Turn, end: TurnEnd) {
  const { error } = end;
  const isOver = turn.isRetry || turn.endedBy === "stop" || turn.endedBy === "replacement";
  if (parentId === null || isOver || error?.code !== "limit-reached" || !error.resetsAt) {
    return { end, retryAt: null };
  }
  const message = `${error.message} Clanki tries once more after it resets.`;
  return {
    end: { ...end, error: { ...error, message } },
    retryAt: new Date(error.resetsAt.getTime() + RETRY_MARGIN_MS),
  };
}

/** An answer that the server or the next message ended must not count as stopped. */
function describeStop({ endedBy, answer }: Turn, end: TurnEnd): TurnEnd {
  if (end.status !== "stopped") {
    return end;
  }
  switch (endedBy) {
    case "itself":
    case "stop":
      return end;
    case "replacement":
      return isLeftAtQuestion(answer) ? { ...end, status: "done" } : end;
    case "server":
      return failure(INTERRUPTED.code, INTERRUPTED.message);
  }
}
