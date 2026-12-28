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

const isReportOfDoneTask = ({ role, parts }: Pick<ChatMessage, "role" | "parts">) =>
  role === "clanki" &&
  parts.length > 0 &&
  parts.every((part) => part.type === "report" && part.status === "done");

/**
 * The messages for the user to see: without the answers that stayed silent, and without the reports
 * of finished tasks that those were about. A task that failed or was stopped keeps its line.
 */
export function withoutSilence<Message extends Pick<ChatMessage, "role" | "parts">>(
  messages: readonly Message[],
) {
  let isBeforeSilence = false;
  return messages
    .toReversed()
    .filter((message) => {
      if (isSilent(message)) {
        isBeforeSilence = true;
        return false;
      }
      // Silence answers only what Clanki added, so anything else ends what it was about.
      isBeforeSilence &&= message.role === "clanki";
      return !(isBeforeSilence && isReportOfDoneTask(message));
    })
    .toReversed();
}
