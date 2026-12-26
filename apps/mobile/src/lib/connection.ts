import { createContext, use, useSyncExternalStore } from "react";

import { client } from "#/lib/client.ts";
import { getSession, type Session } from "#/lib/session.ts";

/** Null when this phone is not connected. */
export const useSession = () => useSyncExternalStore(client.session.subscribe, getSession);

export const ConnectionContext = createContext<Session | null>(null);

/** The session of the screens that a phone sees once it is connected. */
export function useConnection(): Session {
  const session = use(ConnectionContext);
  if (!session) {
    throw new Error("Use this inside the connected screens");
  }
  return session;
}
