import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Device } from "@clanki/contracts/api/devices";
import {
  CUSTOM_SERVER,
  type McpServerRecord,
  OFFER_SERVER_TOOL,
  offerServerSchema,
} from "@clanki/contracts/integrations/mcp";
import { mcpCatalog, type McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import type { ChatPart } from "@clanki/contracts/chats/types";

import { canConnectServers } from "./connections.ts";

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
  | { type: "available"; entry: McpCatalogEntry }
  | { type: "added"; server: McpServerRecord }
  | { type: "gone" };

/** What it is now, because the user can also connect and disconnect servers in the settings. */
export function getServerOffer(offered: string, servers: readonly McpServerRecord[]): ServerOffer {
  const server = servers.find(({ id, catalogId }) => id === offered || catalogId === offered);
  if (server) {
    return { type: "added", server };
  }
  const entry = mcpCatalog.find(({ id }) => id === offered);
  return entry ? { type: "available", entry } : { type: "gone" };
}

/**
 * What the card of an offer shows. Each app draws every state and decides nothing itself. It does that in
 * a `switch` without a `default`, so that a new state does not compile until each app draws it.
 */
export type ServerCard =
  | { type: "loading" }
  | { type: "hidden" }
  | { type: "address-form" }
  | { type: "connect"; entry: McpCatalogEntry }
  | { type: "sign-in-again"; server: McpServerRecord }
  | { type: "connected"; server: McpServerRecord; canContinue: boolean }
  | { type: "gone" };

/** A sign-in cannot return to a web browser, so there the user has to go to an app. */
export type WebServerCard =
  | ServerCard
  /** Without an entry for a server whose address the user types. */
  | { type: "connect-in-app"; entry: McpCatalogEntry | null }
  | { type: "sign-in-again-in-app"; server: McpServerRecord };

type CardFacts = {
  offered: string;
  /** The server that the user added with the form of this card, which nothing else tells. */
  addedId: string | null;
  servers: readonly McpServerRecord[] | undefined;
  /** Whether nothing came after the answer with this card. */
  isLatest: boolean;
  isAnswering: boolean;
};

export function getServerCard({
  offered,
  addedId,
  servers,
  isLatest,
  isAnswering,
}: CardFacts): ServerCard {
  const wanted = addedId ?? offered;
  if (wanted === CUSTOM_SERVER && !isLatest) {
    return { type: "hidden" };
  }
  if (!servers) {
    return { type: "loading" };
  }
  if (wanted === CUSTOM_SERVER) {
    return { type: "address-form" };
  }
  const offer = getServerOffer(wanted, servers);
  switch (offer.type) {
    case "added":
      return offer.server.status === "connected"
        ? { type: "connected", server: offer.server, canContinue: isLatest && !isAnswering }
        : { type: "sign-in-again", server: offer.server };
    case "available":
      return { type: "connect", entry: offer.entry };
    case "gone":
      return offer;
  }
}

/** For the web app, which the desktop app shows too. */
export function getWebServerCard(facts: CardFacts, kind: Device["kind"]): WebServerCard {
  const card = getServerCard(facts);
  if (canConnectServers(kind)) {
    return card;
  }
  switch (card.type) {
    case "address-form":
      return { type: "connect-in-app", entry: null };
    case "connect":
      return { type: "connect-in-app", entry: card.entry };
    case "sign-in-again":
      return { type: "sign-in-again-in-app", server: card.server };
    case "loading":
    case "hidden":
    case "connected":
    case "gone":
      return card;
  }
}

/** Where the user chooses what Clanki can use there, or null when there is nothing to choose now. */
export const getAccessUrl = ({ catalogId, status }: McpServerRecord) =>
  status === "connected"
    ? (mcpCatalog.find(({ id }) => id === catalogId)?.app?.accessUrl ?? null)
    : null;

/** Sent as the words of the user, so without a name that the server chose itself. */
export function getContinueMessage({ catalogId }: McpServerRecord) {
  const entry = mcpCatalog.find(({ id }) => id === catalogId);
  return {
    text: `I connected ${entry?.name ?? "the service"}. Please go on.`,
    images: [],
    files: [],
  };
}
