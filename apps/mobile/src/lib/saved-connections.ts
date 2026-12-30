import * as Schema from "effect/Schema";

import { type ServerSession, serverSessionSchema } from "@clanki/client/platform";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

const savedConnectionSchema = Schema.Struct({
  /** Made on this phone, because a server could give the one of another. */
  id: Schema.String,
  session: serverSessionSchema,
});
export type SavedConnection = typeof savedConnectionSchema.Type;

/** The first one is open. */
const savedConnectionsSchema = Schema.fromJsonString(Schema.Array(savedConnectionSchema));

export const formatConnections = (connections: readonly SavedConnection[]) =>
  JSON.stringify(connections.map(({ id, session }) => ({ id, session })));

export const parseConnections = (text: string) => parseOrNull(savedConnectionsSchema, text) ?? [];

/** What versions of the app saved that had only one connection. The first of them had no type. */
export const parseOnlySession = (text: string): ServerSession | null =>
  parseOrNull(serverSessionSchema, { type: "token", ...parseJsonRecord(text) });
