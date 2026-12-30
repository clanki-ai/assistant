import { AnswerRefused, QuestionNotOpen } from "@clanki/providers";
import * as Effect from "effect/Effect";

import {
  describeAnswer,
  fitsQuestions,
  isSkipped,
  type Question,
  type QuestionReply,
} from "@clanki/contracts/chats/questions";

import { isWaitingQuestion } from "./activity.ts";
import { announceHistory, publish } from "./announce.ts";
import { addMessage } from "./messages.ts";
import { replaceAnswer } from "./start-turn.ts";
import {
  type ChatRow,
  findChatRow,
  findOpenQuestions,
  leaveQuestionsOpen,
  saveLateReply,
} from "./store.ts";
import { alone, type Turn, Turns } from "./turns.ts";

/** Goes on with what the user wrote instead of an answer. They can still answer the questions. */
export const leaveQuestions = Effect.fnUntraced(function* (chat: ChatRow, turn: Turn) {
  const ids = turn.answer.parts.filter(isWaitingQuestion).map(({ id }) => id);
  const left = yield* leaveQuestionsOpen(chat.id, ids);
  if (left.length === 0) {
    return;
  }
  for (const { id } of left) {
    publish(turn, { type: "question-left", id });
  }
  yield* replaceAnswer(chat, turn, null);
});

const describeReply = (questions: readonly Question[], { answers }: QuestionReply) =>
  questions
    .flatMap(({ question }, index) => {
      const answer = answers[index];
      return answer && !isSkipped(answer) ? `${question} **${describeAnswer(answer)}**` : [];
    })
    .join("\n\n");

export const answerQuestion = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  questionId: string,
  reply: QuestionReply,
) {
  const { running } = yield* Turns;
  const answer = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    const turn = running.get(chatId);
    if (turn?.answer.parts.some((part) => isWaitingQuestion(part) && part.id === questionId)) {
      return yield* turn.session.answer(questionId, reply);
    }
    const questions = yield* findOpenQuestions(chatId, questionId);
    if (!questions) {
      return yield* Effect.fail(new QuestionNotOpen());
    }
    if (!fitsQuestions(reply, questions)) {
      return yield* Effect.fail(new AnswerRefused());
    }
    const text = describeReply(questions, reply);
    if (text !== "") {
      yield* addMessage(chat, { role: "user", text, images: [], files: [] });
    }
    // Last, so that the user can try again when the message could not be sent.
    yield* saveLateReply(chatId, questionId, reply);
    yield* announceHistory(chat);
  });
  yield* alone(chatId, answer);
});
