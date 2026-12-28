import type { Session } from "#/lib/auth/sessions.ts";

const now = new Date();

export const testSession: Session = {
  id: "session-1",
  userId: "user-1",
  kind: "browser",
  device: null,
  guest: null,
  createdAt: now,
  expiresAt: new Date(now.getTime() + 60_000),
};
