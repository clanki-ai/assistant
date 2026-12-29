import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  CUSTOM_SERVER,
  type McpServerRecord,
  OFFER_SERVER_TOOL,
  offerServerSchema,
} from "@clanki/contracts/integrations/mcp";
import { mcpCatalog, type McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import type { ChatPart } from "@clanki/contracts/chats/types";

const parseOffer = Schema.decodeUnknownOption(offerServerSchema);

/** The server that the AI offers to connect here, or null when this is something else. */
export function getOfferedServer(part: ChatPart): string | null {
  if (
    part.type !== "tool-call" ||
    part.name !== OFFER_SERVER_TOOL ||
    part.origin ||
    part.state !== "finished"
  ) {
    return null;
  }
  return Option.getOrNull(parseOffer(part.input))?.server ?? null;
}

export type ServerOffer =
  | { type: "custom" }
  | { type: "available"; entry: McpCatalogEntry }
  | { type: "added"; server: McpServerRecord }
  | { type: "gone" };

/** What it is now, because the user can also connect and disconnect servers in the settings. */
export function getServerOffer(offered: string, servers: readonly McpServerRecord[]): ServerOffer {
  if (offered === CUSTOM_SERVER) {
    return { type: "custom" };
  }
  const server = servers.find(({ id, catalogId }) => id === offered || catalogId === offered);
  if (server) {
    return { type: "added", server };
  }
  const entry = mcpCatalog.find(({ id }) => id === offered);
  return entry ? { type: "available", entry } : { type: "gone" };
}

/** Whether the chat went on without the form for an address, which the user then no longer needs there. */
export const isOver = (offered: string, isLatest: boolean) =>
  offered === CUSTOM_SERVER && !isLatest;

/** Where the user chooses what Clanki can read there, or null when signing in was enough. */
export const getAccessUrl = ({ catalogId }: Pick<McpServerRecord, "catalogId">) =>
  mcpCatalog.find(({ id }) => id === catalogId)?.app?.accessUrl ?? null;

/** Sent as the words of the user, so without a name that the server chose itself. */
export function getContinueMessage({ catalogId }: McpServerRecord) {
  const entry = mcpCatalog.find(({ id }) => id === catalogId);
  return { text: `I connected ${entry?.name ?? "the service"}. Please go on.`, images: [] };
}
