import { createContext, use } from "react";

import type { Task } from "@clanki/contracts/chats/tasks";
import type { Chat, ChatPart } from "@clanki/contracts/chats/types";

const isWaiting = (part: ChatPart) =>
  (part.type === "tool-call" || part.type === "question") && part.state === "waiting";

/**
 * Of all that Clanki waits for, what the user sees first. Only this one stands out, because several
 * at once would all shout. Null when it waits for nothing: a question can stay open while it goes on.
 */
export function findCurrentRequest(
  chat: Pick<Chat, "messages"> | undefined,
  tasks: ReadonlyArray<Pick<Task, "requests">>,
): string | null {
  const parts = [
    ...(chat?.messages ?? []).flatMap((message) => message.parts),
    ...tasks.flatMap(({ requests }) => requests),
  ];
  const first = parts.find(isWaiting);
  return first && "id" in first ? first.id : null;
}

/** The ID that `findCurrentRequest` gives, for the cards in the chat. */
export const CurrentRequestContext = createContext<string | null>(null);

export const useIsCurrentRequest = (id: string) => use(CurrentRequestContext) === id;
