import { createContext, use, useSyncExternalStore } from "react";

import { client } from "#/lib/client.ts";
import { getSpace, type ServerSession } from "@clanki/client/platform";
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

/** The name of the space that this phone is a guest of, or null when it is the owner's. */
export const useSpace = () => getSpace(useConnection());
