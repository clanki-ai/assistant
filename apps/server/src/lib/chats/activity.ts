import { isBusy } from "@clanki/contracts/chats/call-steps";
import type { QuestionPart } from "@clanki/contracts/chats/questions";
import type { Task } from "@clanki/contracts/chats/tasks";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { ChatMessage, ChatPart, Thread } from "@clanki/contracts/chats/types";

import type { ChatRow } from "./store.ts";
import type { Turn } from "./turns.ts";

export const isWaitingQuestion = (part: ChatPart): part is QuestionPart =>
  part.type === "question" && part.state === "waiting";

const isWaitingCall = (part: ChatPart): part is ToolCallPart =>
  part.type === "tool-call" && part.state === "waiting";

const isOpenCall = (part: ChatPart): part is ToolCallPart =>
  part.type === "tool-call" && isBusy(part.state);

/** Whether it does nothing but wait for the answer to a question. */
export const isAtQuestion = ({ answer: { parts } }: Turn) =>
  parts.some(isWaitingQuestion) && !parts.some(isOpenCall);

export const isLeftAtQuestion = ({ parts }: Pick<ChatMessage, "parts">) =>
  parts.some((part) => part.type === "question" && part.state === "open");

export function getActivity({ answer: { parts } }: Turn): NonNullable<Thread>["activity"] {
  if (parts.some(isWaitingCall)) {
    return "waiting";
  }
  return parts.some(isWaitingQuestion) ? "asking" : "running";
}

export const getRequests = ({ answer: { parts } }: Turn): Task["requests"] =>
  parts.flatMap((part) => (isWaitingQuestion(part) || isWaitingCall(part) ? [part] : []));

/** What an open app shows of it outside of its own chat. */
export const describeActivity = ({ parentId }: Pick<ChatRow, "parentId">, turn: Turn) =>
  [getActivity(turn), ...(parentId === null ? [] : getRequests(turn).map(({ id }) => id))].join(
    "\n",
  );
