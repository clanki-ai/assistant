import { createContext, use } from "react";

import type { Session } from "#/lib/session.ts";

export const ConnectionContext = createContext<Session | null>(null);

/** The session of the screens that a phone sees once it is connected. */
export function useConnection(): Session {
  const session = use(ConnectionContext);
  if (!session) {
    throw new Error("Use this inside the connected screens");
  }
  return session;
}
