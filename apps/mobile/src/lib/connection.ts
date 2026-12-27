import { createContext, use, useSyncExternalStore } from "react";

import { client } from "#/lib/client.ts";
import type { ServerSession } from "@clanki/client/platform";
import { getSession } from "#/lib/session.ts";

export const useSession = () => useSyncExternalStore(client.session.subscribe, getSession);

export const ConnectionContext = createContext<ServerSession | null>(null);

export function useConnection(): ServerSession {
  const session = use(ConnectionContext);
  if (!session) {
    throw new Error("Use this inside the connected screens");
  }
  return session;
}
