import type { QuestionPart } from "./questions.ts";
import type { Chat, ChatMessage, ChatPart, TurnEvent } from "./types.ts";

export function findRunningMessage(chat: Chat): ChatMessage | undefined {
  return chat.messages.find(({ status }) => status === "running");
}

export const INTERRUPTED = {
  code: "interrupted",
  message: "Clanki was interrupted during this answer.",
};

export function applyTurnEvent(message: ChatMessage, event: TurnEvent): ChatMessage {
  const { parts } = message;
  switch (event.type) {
    case "text":
    case "reasoning": {
      const last = parts.at(-1);
      const { type, delta } = event;
      return {
        ...message,
        parts:
          last?.type === type
            ? [...parts.slice(0, -1), { type, text: last.text + delta }]
            : [...parts, { type, text: delta }],
      };
    }
    case "tool-call":
      return { ...message, parts: [...parts, event.call] };
    case "tool-state":
      return {
        ...message,
        parts: parts.map((part) =>
          part.type === "tool-call" && part.id === event.id
            ? { ...part, state: event.state }
            : part,
        ),
      };
    case "question": {
      const { id, questions } = event;
      const question: QuestionPart = {
        type: "question",
        id,
        questions,
        state: "waiting",
        reply: null,
      };
      return { ...message, parts: [...parts, question] };
    }
    case "question-answered":
      return {
        ...message,
        parts: parts.map((part) =>
          part.type === "question" && part.id === event.id
            ? { ...part, state: "answered", reply: event.reply }
            : part,
        ),
      };
    case "question-left":
      return {
        ...message,
        parts: parts.map((part) =>
          part.type === "question" && part.id === event.id ? { ...part, state: "open" } : part,
        ),
      };
    default:
      return {
        ...message,
        status: event.status,
        error: event.error,
        parts: parts.map((part) => closePart(part)),
      };
  }
}

/** Nothing can approve, finish or answer something after its turn, whatever was saved about it. */
function closePart(part: ChatPart): ChatPart {
  if (part.type === "question") {
    return part.state === "waiting" ? { ...part, state: "cancelled" } : part;
  }
  if (part.type !== "tool-call") {
    return part;
  }
  if (part.state === "waiting" || part.state === "ready") {
    return { ...part, state: "cancelled" };
  }
  return part.state === "running" ? { ...part, state: "failed" } : part;
}
