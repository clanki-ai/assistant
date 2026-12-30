import type { Chat } from "@clanki/contracts/chats/types";

import { getCurrentStep } from "./data/chats.ts";
import type { getActivity } from "./tasks.ts";

export type FaceState = "resting" | "thinking" | "writing" | "still";

/** What Clanki's face does. It stands still when the user has to do something. */
export function getFaceState(
  activity: ReturnType<typeof getActivity>,
  /** Of the thread. Without it, the face thinks for as long as an answer takes. */
  chat: Pick<Chat, "messages"> | undefined,
): FaceState {
  switch (activity) {
    case "idle":
      return "resting";
    case "waiting":
    case "asking":
      return "still";
    case "running": {
      const latest = chat?.messages.at(-1);
      // An answer without a step is being written.
      return latest?.status === "running" && getCurrentStep(latest) === null
        ? "writing"
        : "thinking";
    }
  }
}
