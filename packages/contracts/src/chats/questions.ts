import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, trimmed } from "../schema.ts";

/** What each provider turns the questions of its own AI into. */
const questionSchema = Schema.Struct({
  question: nonEmptyStringSchema,
  /** A few words, to tell questions apart. */
  header: Schema.String,
  options: Schema.Array(
    Schema.Struct({
      label: nonEmptyStringSchema,
      description: Schema.String,
      /** The one that the AI would take. */
      isRecommended: Schema.optionalKey(Schema.Literal(true)),
    }),
  ).check(Schema.isMinLength(1)),
  multiSelect: Schema.Boolean,
});
export const questionsSchema = Schema.Array(questionSchema).check(Schema.isMinLength(1));

const MAX_ANSWER_LENGTH = 10_000;

/** Without choices and text, the user skipped the question. */
const answerSchema = Schema.Struct({
  choices: Schema.Array(Schema.String),
  text: trimmed({ maxLength: MAX_ANSWER_LENGTH }),
});
/** One for each question, in the same order. */
export const questionReplySchema = Schema.Struct({
  type: Schema.Literal("answers"),
  answers: Schema.Array(answerSchema),
});
export const storedReplySchema = Schema.Union([
  questionReplySchema,
  /** Of before a message left the questions open. */
  Schema.Struct({
    type: Schema.Literal("message"),
    text: Schema.String,
  }),
]);

export const questionPartSchema = Schema.Struct({
  type: Schema.Literal("question"),
  id: Schema.String,
  questions: questionsSchema,
  /** The AI waits until the user answers. Once they write something else it goes on, and leaves it `open`. */
  state: Schema.Literals(["waiting", "open", "answered", "cancelled"]),
  reply: Schema.NullOr(storedReplySchema),
});

export type Question = typeof questionSchema.Type;
export type QuestionAnswer = typeof answerSchema.Type;
export type QuestionReply = typeof questionReplySchema.Type;
export type QuestionPart = typeof questionPartSchema.Type;

export const isSkipped = ({ choices, text }: QuestionAnswer) => choices.length === 0 && text === "";

export const canAnswer = ({ state }: QuestionPart) => state === "waiting" || state === "open";

export const describeAnswer = ({ choices, text }: QuestionAnswer) =>
  [...choices, text].filter(Boolean).join(", ");

export function fitsQuestions(reply: QuestionReply, questions: readonly Question[]): boolean {
  return (
    reply.answers.length === questions.length &&
    questions.every(({ options, multiSelect }, index) => {
      const { choices, text } = reply.answers[index] ?? { choices: [], text: "" };
      const labels = new Set(options.map(({ label }) => label));
      return (
        new Set(choices).size === choices.length &&
        choices.every((choice) => labels.has(choice)) &&
        (multiSelect || choices.length + (text ? 1 : 0) <= 1)
      );
    })
  );
}
