import type { Connection } from "@clanki/client/platform";

export type Server = Exclude<Connection, { type: "cookie" }>;

export const getServerName = (server: Server) =>
  server.type === "token" ? new URL(server.origin).host : `your computer (${server.relay})`;
