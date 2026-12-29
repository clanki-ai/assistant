import { CUSTOM_SERVER } from "@clanki/contracts/integrations/mcp";
import { mcpCatalog } from "@clanki/contracts/integrations/mcp-catalog";
import { nonEmptyStringSchema } from "@clanki/contracts/schema";
import { McpAlreadyConnected, McpCatalogEntryNotFound } from "@clanki/mcp/errors";
import { listServers } from "@clanki/mcp/servers";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const connectedToolNameSchema = Schema.Struct({
  name: nonEmptyStringSchema.annotate({
    description: "The name as you see it, such as notion__search",
  }),
});

export const describeServers = Effect.fnUntraced(function* (userId: string) {
  const servers = yield* listServers(userId);
  return {
    connected: servers.map(({ id, name, host, status }) => ({ id, name, host, status })),
    available: mcpCatalog
      .filter((entry) => !servers.some(({ catalogId }) => catalogId === entry.id))
      .map(({ id, name, description }) => ({ id, name, description })),
  };
});

/** Only checks it. The chat shows the card, and the user connects the server there. */
export const offerServer = Effect.fnUntraced(function* (userId: string, offered: string) {
  if (offered === CUSTOM_SERVER) {
    return { shown: true };
  }
  const servers = yield* listServers(userId);
  const server = servers.find(({ id, catalogId }) => id === offered || catalogId === offered);
  if (server?.status === "connected") {
    return yield* Effect.fail(new McpAlreadyConnected(server.name));
  }
  if (!server && !mcpCatalog.some(({ id }) => id === offered)) {
    return yield* Effect.fail(new McpCatalogEntryNotFound());
  }
  return { shown: true };
});
