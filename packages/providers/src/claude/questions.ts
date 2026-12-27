import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import {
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
  !answer || isSkipped(answer)
    ? NO_ANSWER
    : [...answer.choices, answer.text].filter(Boolean).join(", ");

function toClaudeAnswers(questions: readonly Question[], reply: QuestionReply) {
  return reply.type === "message"
    ? { answers: {}, response: reply.text }
    : {
        answers: Object.fromEntries(
          questions.map(({ question }, index) => [question, toText(reply.answers[index])]),
        ),
      };
}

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
  const reply = await turn.ask(id, input.questions);
  return {
    behavior: "allow",
    updatedInput: { ...args, ...toClaudeAnswers(input.questions, reply) },
  };
}
