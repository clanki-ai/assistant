import type { AppError } from "@clanki/contracts/errors";
import type { Db } from "@clanki/db/service";
import type { ToolAnswer, ToolCall, ToolName, ToolSchemas } from "@clanki/engine/automations";
import type { IcloudSync, IntegrationSettings } from "@clanki/integrations";
import type { McpServers } from "@clanki/mcp/servers";
import type { McpSettings } from "@clanki/mcp/settings";
import type { Vm } from "@clanki/vm";
import type * as Effect from "effect/Effect";

export type SourceServices = Db | IcloudSync | IntegrationSettings | McpServers | McpSettings | Vm;

/** Where connected tools come from. */
export type ToolSource = {
  /** By the name that the AI sees. */
  findByName: (userId: string, name: string) => Effect.Effect<ToolName | null, never, Db>;
  /** Null for a tool that the user does not have. */
  describe: (
    userId: string,
    name: ToolName,
  ) => Effect.Effect<
    (ToolSchemas & { server: string; description: string | null }) | null,
    never,
    Db
  >;
  call: (call: ToolCall) => Effect.Effect<ToolAnswer, AppError, SourceServices>;
  /** Whether nothing can happen twice when a call that failed with this is made again. */
  canCallAgain: (error: AppError) => boolean;
};
