import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { ICLOUD_PREFIX } from "@clanki/contracts/integrations/icloud-events";
import { parseJsonRecord } from "@clanki/contracts/parse";
import { mcpServers, mcpTools } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { listStoredServers } from "./servers.ts";

/** Vendors take 64 characters, and Claude Code puts `mcp__clanki__` before the name. */
const MAX_NAME_LENGTH = 51;
const MAX_PREFIX_LENGTH = 20;

function takeName(wanted: string, maxLength: number, taken: Set<string>): string {
  let name = wanted.slice(0, maxLength);
  for (let count = 2; taken.has(name); count += 1) {
    const suffix = `-${count}`;
    name = `${wanted.slice(0, maxLength - suffix.length)}${suffix}`;
  }
  taken.add(name);
  return name;
}

/** Has no `__`, and does not end with `_`, so what follows `__` can never pass for a part of it. */
const toPrefix = (serverName: string) =>
  serverName
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/\p{Mark}/gu, "")
    .replaceAll(/[^a-z0-9]+/g, "_")
    .slice(0, MAX_PREFIX_LENGTH)
    .replaceAll(/^_|_$/g, "") || "server";

const MAX_SHOWN_LENGTH = 200;

/** The first paragraph, because the rest is mostly instructions for the model. */
function shorten(description: string): string {
  const [start = ""] = description.trim().split(/\n\s*\n/);
  const text = start.replaceAll(/\s+/g, " ");
  if (text.length <= MAX_SHOWN_LENGTH) {
    return text;
  }
  const [cut = ""] = /^.{1,199}(?= )|^.{1,199}/u.exec(text) ?? [];
  return `${cut}…`;
}

/** Also of a server with a problem, which does not make an automation that uses it wrong. */
export const findTool = Effect.fnUntraced(function* (
  userId: string,
  { serverId, tool }: { serverId: string; tool: string },
) {
  const rows = yield* query((db) =>
    db
      .select({
        server: mcpServers.name,
        description: mcpTools.description,
        input: mcpTools.inputSchema,
        output: mcpTools.outputSchema,
      })
      .from(mcpTools)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpTools.serverId))
      .where(
        and(eq(mcpServers.userId, userId), eq(mcpServers.id, serverId), eq(mcpTools.name, tool)),
      ),
  );
  const row = rows.at(0);
  return row
    ? {
        ...row,
        input: parseJsonRecord(row.input),
        output: row.output === null ? null : parseJsonRecord(row.output),
      }
    : null;
});

/** Also true for a tool that is gone. */
export const needsApproval = Effect.fnUntraced(function* (serverId: string, tool: string) {
  const rows = yield* query((db) =>
    db
      .select({ approval: mcpTools.approval })
      .from(mcpTools)
      .where(and(eq(mcpTools.serverId, serverId), eq(mcpTools.name, tool))),
  );
  return rows.at(0)?.approval !== "allow";
});

/** The tools of the servers that are connected, without asking those servers. */
export const listConnectedTools = Effect.fnUntraced(function* (userId: string) {
  const servers = yield* listStoredServers(userId);
  const tools = yield* query((db) =>
    db
      .select({ tool: mcpTools })
      .from(mcpTools)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpTools.serverId))
      .where(eq(mcpServers.userId, userId))
      .orderBy(asc(mcpTools.name)),
  );

  const prefixes = new Set<string>([ICLOUD_PREFIX]);
  return servers.flatMap(({ id, name: server, url, status }) => {
    // Also for the others, so that a server does not get the names of one that has a problem.
    const prefix = takeName(toPrefix(server), MAX_PREFIX_LENGTH, prefixes);
    if (status !== "connected") {
      return [];
    }
    const names = new Set<string>();
    return tools
      .filter(({ tool }) => tool.serverId === id)
      .map(({ tool }) => ({
        /** None of Clanki's own tools has `__` in its name. */
        name: `${prefix}__${takeName(
          tool.name.replaceAll(/[^a-zA-Z0-9_-]/g, "_"),
          MAX_NAME_LENGTH - prefix.length - 2,
          names,
        )}`,
        serverId: id,
        origin: {
          server,
          host: new URL(url).host,
          tool: tool.name,
          ...(tool.description?.trim() && { description: shorten(tool.description) }),
        },
        description: tool.description,
        inputSchema: parseJsonRecord(tool.inputSchema),
        outputSchema: tool.outputSchema === null ? null : parseJsonRecord(tool.outputSchema),
      }));
  });
});
