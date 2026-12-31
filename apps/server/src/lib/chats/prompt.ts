import { fence, neutralize } from "@clanki/providers";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import type { ChatMessage } from "@clanki/contracts/chats/types";

import { isLeftAtQuestion } from "./activity.ts";
import { describeOutcome } from "./handover.ts";
import { readText } from "./read-text.ts";

export function describeMessage({ role, parts }: Pick<ChatMessage, "role" | "parts">): string {
  const text = readText(parts);
  if (role === "user") {
    return text || "See what is attached.";
  }
  const reports = parts.filter((part) => part.type === "report");
  return reports.length > 0
    ? reports.map(describeReport).join("\n\n")
    : `<brief>\nFrom the chat that started you as a background task. The user did not type this.\n\n${text}\n</brief>`;
}

const OUTCOMES: Record<TaskReport["status"], string> = {
  done: "It is done.",
  failed: "It failed, so its work can be unfinished. What it did before that stays.",
  stopped: "It was stopped, so its work can be unfinished. What it did before that stays.",
};

const describeReport = ({ taskId, title, status, error, text }: TaskReport) =>
  [
    "<task_report>",
    `From Clanki, not typed by the user. Your background task ${JSON.stringify(neutralize(title))} (id ${taskId}) ended. ${OUTCOMES[status]}${error === null ? "" : ` The reason: ${error}`}`,
    text === ""
      ? "It gave no answer."
      : `${status === "done" ? "Its answer" : "What it wrote until then, which is not a finished answer"}:\n\n${fence(text)}`,
    "</task_report>",
  ].join("\n");

export const describeUnreadableFiles = (files: ReadonlyArray<{ name: string }>) =>
  files.length === 0
    ? undefined
    : `[Note from Clanki: the user attached files that you cannot read, so tell them: ${files.map(({ name }) => JSON.stringify(name)).join(", ")}.]`;

/** The vendor may not save a turn that was stopped, and with it what the task has to do. */
export function describeUnfinishedWork(history: readonly ChatMessage[]): string | undefined {
  const lastDone = history.findLastIndex(
    (message) =>
      message.role === "assistant" && message.status === "done" && !isLeftAtQuestion(message),
  );
  const texts = history
    .slice(lastDone + 1)
    .flatMap(({ role, parts }) => (role === "assistant" ? [] : readText(parts) || []));
  return texts.length === 0
    ? undefined
    : `[Note from Clanki: you did not finish what you were asked before. That was:]\n\n${texts.join("\n\n")}`;
}

/** The vendor's copy can miss how its calls ended. Leaves out text from elsewhere, on purpose. */
export function describeUnfinishedCalls(previous: ChatMessage | undefined): string | undefined {
  const calls =
    previous?.parts.filter((part) => part.type === "tool-call" || part.type === "question") ?? [];
  if (previous?.status === "done" || calls.length === 0) {
    return undefined;
  }
  const outcomes = calls.map((call) => {
    if (call.type === "question") {
      return `question to the user: ${call.state === "answered" ? "answered" : "not answered"}`;
    }
    return `${call.name}: ${describeOutcome(call.state)}`;
  });
  return `[Note from Clanki: your previous answer ended early. Your tool calls in it: ${outcomes.join("; ")}.]`;
}

export function describeLeftQuestions(previous: ChatMessage | undefined): string | undefined {
  const questions = (previous?.parts ?? []).flatMap((part) =>
    part.type === "question" && part.state === "open"
      ? part.questions.map(({ question }) => `- ${question}`)
      : [],
  );
  return questions.length === 0
    ? undefined
    : `[Note from Clanki: the user wrote this message while your questions were open, and did not answer them there. It may be about something else. Deal with the message, and go on with what you asked them for: when the message does not hold the answer to a question, take a sensible guess, and say in a few words what you assumed. Do not ask the same again. The questions stay on their screen, so an answer can still come later. You asked:\n${questions.join("\n")}]`;
}
