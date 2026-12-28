import { OFFER_SERVER_TOOL } from "../integrations/mcp.ts";
import { START_TASK_TOOL } from "./tasks.ts";
import type { ChatMessage, ChatPart } from "./types.ts";

export const STAY_SILENT_TOOL = "stay_silent";

/** Whether it is there for the user to see or answer, so that its message cannot stay hidden. */
export const isForUser = (part: ChatPart) =>
  part.type === "question" ||
  (part.type === "tool-call" &&
    (part.state === "waiting" || part.name === START_TASK_TOOL || part.name === OFFER_SERVER_TOOL));

/**
 * The assistant had nothing to tell about the reports of its tasks, so the user sees and hears
 * nothing of this answer. That includes its text, which is only about staying silent.
 */
export const isSilent = ({ parts }: Pick<ChatMessage, "parts">) =>
  parts.some(
    (part) =>
      part.type === "tool-call" && part.name === STAY_SILENT_TOOL && part.state === "finished",
  ) && !parts.some(isForUser);
