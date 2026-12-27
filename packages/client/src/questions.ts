import { useState } from "react";

import {
  isSkipped,
  type Question,
  type QuestionAnswer,
  type QuestionPart,
} from "@clanki/contracts/chats/questions";

import { answerQuestion, reloadChat } from "./data/chats.ts";
import type { ClientError } from "./errors.ts";
import { useMutation } from "./react.ts";

const EMPTY: QuestionAnswer = { choices: [], text: "" };

function toggleChoice(
  { choices, text }: QuestionAnswer,
  { multiSelect }: Question,
  label: string,
): QuestionAnswer {
  if (!multiSelect) {
    return { choices: [label], text: "" };
  }
  return {
    choices: choices.includes(label)
      ? choices.filter((choice) => choice !== label)
      : [...choices, label],
    text,
  };
}

type QuestionForm = {
  answers: readonly QuestionAnswer[];
  toggle: (index: number, label: string) => void;
  write: (index: number, text: string) => void;
  send: () => void;
  skip: () => void;
  canSend: boolean;
  /** Also until the chat hears about the answer. */
  isSending: boolean;
  error: ClientError | null;
};

export function useQuestionForm(chatId: string, { id, questions }: QuestionPart): QuestionForm {
  const [answers, setAnswers] = useState<readonly QuestionAnswer[]>(() =>
    questions.map(() => EMPTY),
  );
  const answer = useMutation(answerQuestion);
  const reload = useMutation(reloadChat);

  const change = (
    index: number,
    next: (answer: QuestionAnswer, question: Question) => QuestionAnswer,
  ) =>
    setAnswers((current) =>
      questions.map((question, at) => {
        const own = current[at] ?? EMPTY;
        return at === index ? next(own, question) : own;
      }),
    );
  const submit = (given: readonly QuestionAnswer[]) =>
    answer.run(
      { chatId, questionId: id, reply: { type: "answers", answers: given } },
      { onError: () => reload.run(chatId) },
    );
  const isSending = answer.isPending || answer.isSuccess;

  return {
    answers,
    toggle: (index, label) =>
      change(index, (current, question) => toggleChoice(current, question, label)),
    write: (index, text) =>
      change(index, ({ choices }, { multiSelect }) => ({
        choices: multiSelect || text.trim() === "" ? choices : [],
        text,
      })),
    send: () => submit(answers),
    skip: () => submit(questions.map(() => EMPTY)),
    canSend:
      !isSending && answers.some(({ choices, text }) => !isSkipped({ choices, text: text.trim() })),
    isSending,
    error: answer.error,
  };
}

export type AnsweredQuestion = { question: string; answer: string | null };

/** What the chat shows once the question is over. The answer is null when there is none. */
export function describeAnswers({ questions, reply }: QuestionPart): {
  answers: AnsweredQuestion[];
  message: string | null;
} {
  const given = reply?.type === "answers" ? reply.answers : [];
  return {
    answers: questions.map(({ question }, index) => {
      const { choices, text } = given[index] ?? EMPTY;
      return { question, answer: [...choices, text].filter(Boolean).join(", ") || null };
    }),
    message: reply?.type === "message" ? reply.text : null,
  };
}
