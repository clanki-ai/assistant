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
  hasFailed: () => boolean;
  isLooking: () => boolean;
  look: () => void;
  /** Stops the server. */
  install: () => void;
};

export function answerUpdateRequest(
  message: unknown,
  current: string,
  updates: Updates,
): DesktopUpdateReply | null {
  if (parseOrNull(lookForUpdateSchema, message)) {
    updates.look();
    return null;
  }
  const request = parseOrNull(desktopUpdateRequestSchema, message);
  if (!request) {
    return null;
  }
  if (request.action === "install") {
    // After the reply, because this stops the server.
    setImmediate(updates.install);
  }
  return {
    type: "update",
    id: request.id,
    state: {
      current,
      version: updates.getVersion(),
      notes: updates.getNotes(),
      releasedAt: updates.getReleasedAt(),
      isLooking: updates.isLooking(),
      hasFailed: updates.hasFailed(),
    },
  };
}
