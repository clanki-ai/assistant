import {
  type AiError,
  ContainmentBroken,
  OutcomeNotSaved,
  type SessionEvent,
  type UserMessage,
} from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { notifyPhones } from "#/lib/notifications.ts";
import { captureError } from "#/lib/sentry/capture.ts";
import type { TurnEvent } from "@clanki/contracts/chats/types";
import { query } from "@clanki/db/service";

import { describeActivity, isAtQuestion } from "./activity.ts";
import { announceChat, announceHistory, publish } from "./announce.ts";
import { report } from "./report-error.ts";
import { closeOlderQuestions, saveAnswerParts } from "./store.ts";
import { type Turn, type TurnChat, Turns } from "./turns.ts";

export type TurnEnd = TurnEvent & { type: "end" };

export function failure(code: string, message: string, resetsAt?: Date): TurnEnd {
  return {
    type: "end",
    status: "failed",
    error: { code, message, ...(resetsAt && { resetsAt }) },
  };
}

export const readAnswer = Effect.fnUntraced(function* (
  chat: TurnChat,
  turn: Turn,
  message: UserMessage,
) {
  const { session } = turn;
  const events = yield* session.send(message);
  const reading = yield* events.pipe(
    Stream.tap((event) => followEvent(chat, turn, event)),
    Stream.runLast,
    Effect.forkChild({ uninterruptible: true }),
  );
  // Goes on reading after an interruption: the session still tells how its calls ended.
  yield* Effect.interruptible(Fiber.await(reading)).pipe(
    Effect.onInterrupt(() => {
      // Whoever else stops an answer says so first.
      if (turn.endedBy === "itself") {
        turn.endedBy = "server";
      }
      return session.stop;
    }),
    Effect.exit,
  );
  return yield* Fiber.join(reading).pipe(Effect.flatMap(endOfAnswer), Effect.catch(endByError));
}, Effect.scoped);

const followEvent = Effect.fnUntraced(function* (chat: TurnChat, turn: Turn, event: SessionEvent) {
  const { deliveries } = yield* Turns;
  const chatId = chat.id;
  if (event.type === "done") {
    return;
  }
  if (event.type === "forgot") {
    turn.known.notes = null;
    return;
  }
  const activity = describeActivity(chat, turn);
  if (event.type === "tool-call" && event.needsApproval) {
    turn.approvalIds.add(event.id);
  }
  publish(turn, toTurnEvent(event));
  if (event.type !== "text" && event.type !== "reasoning") {
    yield* saveAnswerParts(turn.answer);
  }
  if (describeActivity(chat, turn) !== activity) {
    announceChat(chat);
  }
  if (event.type === "question") {
    const asked = turn.answer.parts.flatMap((part) => (part.type === "question" ? part.id : []));
    if (yield* closeOlderQuestions(chatId, asked)) {
      // The user can start over meanwhile, which closes the chat.
      yield* announceHistory(chat).pipe(Effect.catchTag("ChatNotFound", () => Effect.void));
    }
  }
  if (isAtQuestion(turn)) {
    // The user can have written something before it asked.
    yield* Queue.offer(deliveries, null);
  }
  const news =
    event.type === "question"
      ? {
          about: "question" as const,
          text: event.questions.map(({ question }) => question).join("\n"),
        }
      : event.type === "tool-call" && event.needsApproval
        ? { about: "approval" as const }
        : null;
  if (news) {
    turn.mustAnswer = true;
    // The answer goes on without it.
    const { parentId } = chat;
    const asker = parentId === null ? { chatId } : { chatId: parentId, taskId: chatId };
    yield* query((db) => notifyPhones(db, { ...asker, ...news })).pipe(
      Effect.catchCause((cause) => report(Cause.squash(cause))),
    );
  }
});

const endOfAnswer = Effect.fnUntraced(function* (last: Option.Option<SessionEvent>) {
  const event = Option.getOrUndefined(last);
  if (event?.type !== "done") {
    return yield* Effect.die(new Error("The session ended without a last event."));
  }
  const end: TurnEnd = { type: "end", status: event.stopped ? "stopped" : "done", error: null };
  return end;
});

/** Two of these name tools and calls. The report has their own message. */
function describeError(error: AiError): string {
  if (error instanceof ContainmentBroken) {
    return "The assistant tried something that Clanki does not allow, so Clanki stopped the answer.";
  }
  return error instanceof OutcomeNotSaved
    ? "Clanki could not save what the assistant did. Check whether it was done before you ask again."
    : error.message;
}

const endByError = (error: AiError) =>
  Effect.sync(() => {
    if (error.code === "containment" || error.code === "failed") {
      captureError(error, { source: "chat" });
    }
    const resetsAt = "resetsAt" in error ? error.resetsAt : undefined;
    return failure(error.code, describeError(error), resetsAt);
  });

function toTurnEvent(event: Exclude<SessionEvent, { type: "done" | "forgot" }>): TurnEvent {
  switch (event.type) {
    case "tool-call": {
      const { needsApproval, ...call } = event;
      return { type: "tool-call", call: { ...call, state: needsApproval ? "waiting" : "ready" } };
    }
    case "tool-running":
      return { type: "tool-state", id: event.id, state: "running" };
    case "tool-finished":
      return { type: "tool-state", id: event.id, state: event.outcome };
    default:
      return event;
  }
}
