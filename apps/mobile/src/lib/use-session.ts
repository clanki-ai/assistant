import { createContext, use } from "react";

import type { Session } from "#/lib/session.ts";

export type SessionState = {
  /** Null when this phone is not connected. */
  session: Session | null;
  /** Why it is not, when the user did not ask for that. */
  notice: { title: string; error: Error | string } | null;
};
type SessionActions = SessionState & {
  open: (session: Session) => void;
  /** Forgets the session on this phone. Ending it on the server comes first. */
  leave: (notice?: SessionState["notice"]) => Promise<void>;
};

export const SessionContext = createContext<SessionActions | null>(null);

export function useSession(): SessionActions {
  const context = use(SessionContext);
  if (!context) {
    throw new Error("Use this inside a SessionProvider");
  }
  return context;
}
