import { getSpace, type ServerSession } from "@clanki/client/platform";

export const getServerName = (server: ServerSession) =>
  server.type === "token" ? new URL(server.origin).host : "your Clanki";

/** What a connection is called in a list. */
export const getConnectionName = (session: ServerSession) =>
  getSpace(session) ?? (session.type === "token" ? getServerName(session) : "Your Clanki");
