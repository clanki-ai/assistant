import { BUILTIN_TOOL_NAMES } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import * as Result from "effect/Result";

import { foreignToolError } from "../errors.ts";
import type { Block } from "../session.ts";
import { parseSupportedVersion } from "./program.ts";

export const SERVER_NAME = "clanki";
const TOOL_PREFIX = `mcp__${SERVER_NAME}__`;
/** How Claude Code has the model answer in the shape of a schema. It does nothing else. */
const STRUCTURED_OUTPUT_TOOL = "StructuredOutput";

/** Parts of an answer that do nothing on this machine or at the vendor. */
const HARMLESS_CONTENT = new Set([
  "text",
  "thinking",
  "redacted_thinking",
  "fallback",
  "compaction",
]);

export function toAppToolName(claudeName: string): string | undefined {
  return claudeName.startsWith(TOOL_PREFIX) ? claudeName.slice(TOOL_PREFIX.length) : undefined;
}

/** @internal Exported for its tests. */
export function toClaudeToolName(appName: string): string {
  return `${TOOL_PREFIX}${appName}`;
}

/** Environment that belongs to the lockdown. */
export const LOCKDOWN_ENVIRONMENT = {
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};

/**
 * Leaves Claude Code with no tools of its own and nothing from the user's configuration.
 *
 * Policy that an administrator installed on the machine still applies: Claude Code has no option
 * against that. `ClaudeGuard` ends the turn if such policy adds a tool or a server.
 */
export const LOCKDOWN_OPTIONS = {
  tools: [],
  disallowedTools: [...BUILTIN_TOOL_NAMES],
  settingSources: [],
  settings: { autoMemoryEnabled: false, disableClaudeAiConnectors: true },
  settingsDelivery: "initialize",
  strictMcpConfig: true,
  skills: [],
  plugins: [],
  // Asks for every tool, because none is allowed beforehand.
  permissionMode: "default",
  // Otherwise `@path` in a message reads that file, and `/name` runs a command.
  verbatimPrompts: true,
} satisfies Options;

/** Ends the turn with an error as soon as Claude Code has or uses anything that is not ours. */
export class ClaudeGuard {
  private readonly allowed: ReadonlySet<string>;
  private readonly endTurn: Block;
  private hasBlocked = false;

  constructor(options: { appTools: readonly string[]; structuredOutput?: boolean; block: Block }) {
    this.allowed = new Set([
      ...options.appTools.map(toClaudeToolName),
      ...(options.structuredOutput ? [STRUCTURED_OUTPUT_TOOL] : []),
    ]);
    this.endTurn = options.block;
  }

  /** Runs before every tool call, also for those that need no permission. */
  readonly hooks: NonNullable<Options["hooks"]> = {
    PreToolUse: [
      {
        hooks: [
          (input) => {
            if (input.hook_event_name !== "PreToolUse" || this.checkTool(input.tool_name)) {
              return Promise.resolve({});
            }
            return Promise.resolve({
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                permissionDecision: "deny",
                permissionDecisionReason: "Only the app's own tools are available.",
              },
            });
          },
        ],
      },
    ],
  };

  private readonly block: Block = (error) => {
    this.hasBlocked = true;
    this.endTurn(error);
  };

  checkTool(name: string): boolean {
    if (this.allowed.has(name)) {
      return true;
    }
    this.block(foreignToolError("Claude", name));
    return false;
  }

  /** False once anything was wrong, also before this message. */
  checkMessage(message: SDKMessage): boolean {
    if (message.type === "system" && message.subtype === "init") {
      const version = parseSupportedVersion(message.claude_code_version);
      if (Result.isFailure(version)) {
        this.block(version.failure);
      }
      for (const tool of message.tools) {
        this.checkTool(tool);
      }
      for (const { name, source } of message.mcp_servers) {
        if (name !== SERVER_NAME || source !== "sdk") {
          this.block(foreignToolError("Claude", `the server ${name}`));
        }
      }
    } else if (message.type === "assistant") {
      if (message.parent_tool_use_id !== null) {
        this.block(foreignToolError("Claude", "a subagent"));
      }
      for (const part of message.message.content) {
        if (part.type === "tool_use") {
          this.checkTool(part.name);
        } else if (!HARMLESS_CONTENT.has(part.type)) {
          this.block(foreignToolError("Claude", part.type));
        }
      }
    }
    return !this.hasBlocked;
  }
}
