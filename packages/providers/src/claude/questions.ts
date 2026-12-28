import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import {
  describeAnswer,
  isSkipped,
  type Question,
  type QuestionAnswer,
  type QuestionReply,
  questionsSchema,
} from "@clanki/contracts/chats/questions";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Turn } from "../session.ts";

const parseInput = Schema.decodeUnknownOption(Schema.Struct({ questions: questionsSchema }));

/** Claude Code tells the model that a question with this answer got none. */
const NO_ANSWER = "[No preference]";

const toText = (answer: QuestionAnswer | undefined) =>
  !answer || isSkipped(answer) ? NO_ANSWER : describeAnswer(answer);

const toClaudeAnswers = (questions: readonly Question[], { answers }: QuestionReply) =>
  Object.fromEntries(questions.map(({ question }, index) => [question, toText(answers[index])]));

/** Claude Code tells the model to add this to the label of the choice that it would take. */
const RECOMMENDED = /\s*\(recommended\)$/i;

const markRecommended = (question: Question): Question => ({
  ...question,
  options: question.options.map((option) => {
    const label = option.label.replace(RECOMMENDED, "");
    return label === "" || label === option.label
      ? option
      : { ...option, label, isRecommended: true };
  }),
});

/** Claude Code calls its own tool with the input from here, which holds the answers of the user. */
export async function askThroughClaude(
  turn: Pick<Turn, "ask">,
  id: string,
  args: Record<string, unknown>,
): Promise<PermissionResult> {
  const input = Option.getOrUndefined(parseInput(args));
  if (!input) {
    return { behavior: "deny", message: "These questions do not have the right shape." };
  }
  const questions = input.questions.map(markRecommended);
  const reply = await turn.ask(id, questions);
  return {
    behavior: "allow",
    updatedInput: { ...args, answers: toClaudeAnswers(questions, reply) },
  };
}
