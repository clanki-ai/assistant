import {
  desktopUpdateRequestSchema,
  type DesktopUpdateReply,
  lookForUpdateSchema,
} from "@clanki/contracts/api/desktop-update";
import { parseOrNull } from "@clanki/contracts/parse";

export { readReleaseNotes } from "./release-notes.ts";

type Updates = {
  /** The downloaded one. */
  getVersion: () => string | null;
  getNotes: () => string | null;
  getReleasedAt: () => string | null;
  hasFailed?: () => boolean;
  isLooking: () => boolean;
  look: () => void;
  /** Stops the server. */
  install: () => void;
};

/** Without updates, which is from source, the answer is that there is none. */
export function answerUpdateRequest(
  message: unknown,
  current: string | null,
  updates: Updates | null,
): DesktopUpdateReply | null {
  if (parseOrNull(lookForUpdateSchema, message)) {
    updates?.look();
    return null;
  }
  const request = parseOrNull(desktopUpdateRequestSchema, message);
  if (!request) {
    return null;
  }
  if (request.action === "install" && updates) {
    // After the reply, because this stops the server.
    setImmediate(updates.install);
  }
  return {
    type: "update",
    id: request.id,
    state: {
      current,
      version: updates?.getVersion() ?? null,
      notes: updates?.getNotes() ?? null,
      releasedAt: updates?.getReleasedAt() ?? null,
      isLooking: updates?.isLooking() ?? false,
      ...(updates?.hasFailed ? { hasFailed: updates.hasFailed() } : {}),
    },
  };
}
