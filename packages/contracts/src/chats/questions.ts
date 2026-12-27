import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, trimmed } from "../schema.ts";

/** What each provider turns the questions of its own AI into. */
const questionSchema = Schema.Struct({
  question: nonEmptyStringSchema,
  /** A few words, to tell questions apart. */
  header: Schema.String,
  options: Schema.Array(
    Schema.Struct({ label: nonEmptyStringSchema, description: Schema.String }),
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
export const questionReplySchema = Schema.Union([
  /** One for each question, in the same order. */
  Schema.Struct({ type: Schema.Literal("answers"), answers: Schema.Array(answerSchema) }),
  /** What the user wrote instead of answering the questions one by one. */
  Schema.Struct({
    type: Schema.Literal("message"),
    text: trimmed({ minLength: 1, maxLength: MAX_ANSWER_LENGTH }),
  }),
]);

export const questionPartSchema = Schema.Struct({
  type: Schema.Literal("question"),
  id: Schema.String,
  questions: questionsSchema,
  state: Schema.Literals(["waiting", "answered", "cancelled"]),
  reply: Schema.NullOr(questionReplySchema),
});

export type Question = typeof questionSchema.Type;
export type QuestionAnswer = typeof answerSchema.Type;
export type QuestionReply = typeof questionReplySchema.Type;
export type QuestionPart = typeof questionPartSchema.Type;

export const isSkipped = ({ choices, text }: QuestionAnswer) => choices.length === 0 && text === "";

export function fitsQuestions(reply: QuestionReply, questions: readonly Question[]): boolean {
  return (
    reply.type === "message" ||
    (reply.answers.length === questions.length &&
      questions.every(({ options, multiSelect }, index) => {
        const { choices, text } = reply.answers[index] ?? { choices: [], text: "" };
        const labels = new Set(options.map(({ label }) => label));
        return (
          new Set(choices).size === choices.length &&
          choices.every((choice) => labels.has(choice)) &&
          (multiSelect || choices.length + (text ? 1 : 0) <= 1)
        );
      }))
  );
}
