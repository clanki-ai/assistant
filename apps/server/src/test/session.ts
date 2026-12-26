import type { Session } from "#/lib/auth/sessions.ts";

const now = new Date();

/** A session of the user that `createTestUser()` makes. */
export const testSession: Session = {
  id: "session-1",
  userId: "user-1",
  kind: "browser",
  device: null,
  createdAt: now,
  expiresAt: new Date(now.getTime() + 60_000),
};
