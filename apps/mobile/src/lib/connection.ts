import { createContext, use, useSyncExternalStore } from "react";

import { getSpace, type ServerSession } from "@clanki/client/platform";
import { type Connection, getOpenConnection, subscribeToConnections } from "#/lib/connections.ts";

/** Null when there is none. */
export const useOpenConnection = () =>
  useSyncExternalStore(subscribeToConnections, getOpenConnection);

export const ConnectionContext = createContext<Connection | null>(null);

/** The one that the screen belongs to. */
export function useConnection(): Connection {
  const connection = use(ConnectionContext);
  if (!connection) {
    throw new Error("Use this inside the connected screens");
  }
  return connection;
}

export const useSession = (): ServerSession => useConnection().session;

/** The name of the space that this phone is a guest of, or null when it is the owner's. */
export const useSpace = () => getSpace(useSession());
