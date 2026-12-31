import { BUILTIN_TOOL_NAMES } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import * as Result from "effect/Result";
import { z } from "zod";

import { foreignToolError } from "../errors.ts";
import { createFence, neutralize } from "../outside-content.ts";
import type { Block, SearchResults, WebSearch } from "../session.ts";
import { parseSupportedVersion } from "./program.ts";

export const SERVER_NAME = "clanki";
const TOOL_PREFIX = `mcp__${SERVER_NAME}__`;
/** How Claude Code has the model answer in the shape of a schema. It does nothing else. */
const STRUCTURED_OUTPUT_TOOL = "StructuredOutput";

/** Claude Code searches at Anthropic, and only the results come back to this machine. */
const WEB_SEARCH_TOOL = "WebSearch";
/** Claude Code shows nothing itself: it takes the answers from what `canUseTool` returns. */
export const QUESTION_TOOL = "AskUserQuestion";
const webSearchInputSchema = z.object({ query: z.string() });
/** The texts are from the model that searched. */
const webSearchOutputSchema = z.object({
  query: z.string(),
  results: z.array(
    z.union([z.object({ content: z.array(z.object({ url: z.string() })) }), z.string()]),
  ),
});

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

export const LOCKDOWN_ENVIRONMENT = {
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};

type BuiltIns = { webSearch?: boolean; questions?: boolean };

/** Policy of an administrator still applies. `ClaudeGuard` ends the turn if that adds a tool. */
export const LOCKDOWN_OPTIONS = {
  tools: [],
  disallowedTools: [...BUILTIN_TOOL_NAMES],
  settingSources: [],
  settings: {
    autoMemoryEnabled: false,
    disableClaudeAiConnectors: true,
    // Also when the user turned it off for themselves, which is not in `settingSources`. A chat that
    // no longer fits would then fail on every message.
    autoCompactEnabled: true,
  },
  settingsDelivery: "initialize",
  strictMcpConfig: true,
  skills: [],
  plugins: [],
  // Asks for every tool, because none is allowed beforehand.
  permissionMode: "default",
  // Otherwise `@path` in a message reads that file, and `/name` runs a command.
  verbatimPrompts: true,
} satisfies Options;

const listBuiltIns = ({ webSearch, questions }: BuiltIns): string[] => [
  ...(webSearch ? [WEB_SEARCH_TOOL] : []),
  ...(questions ? [QUESTION_TOOL] : []),
];

export function allowBuiltIns(builtIns: BuiltIns) {
  const tools = listBuiltIns(builtIns);
  return {
    tools,
    disallowedTools: BUILTIN_TOOL_NAMES.filter((name) => !tools.includes(name)),
  } satisfies Options;
}

export function findWebSearches(message: SDKMessage): WebSearch[] {
  if (message.type !== "assistant") {
    return [];
  }
  return message.message.content.flatMap((part) => {
    if (part.type !== "tool_use" || part.name !== WEB_SEARCH_TOOL) {
      return [];
    }
    // Claude Code refuses a search without a query.
    const input = webSearchInputSchema.safeParse(part.input).data;
    return input ? [{ id: part.id, query: input.query }] : [];
  });
}

/** Our own tools give no `tool_use_result` like this, and only the record of a search takes it. */
export function findSearchResults(message: SDKMessage): SearchResults[] {
  if (message.type !== "user" || typeof message.message.content === "string") {
    return [];
  }
  const output = webSearchOutputSchema.safeParse(message.tool_use_result).data;
  if (!output) {
    return [];
  }
  const addresses = output.results.flatMap((result) =>
    typeof result === "string" ? [] : result.content.map(({ url }) => url),
  );
  return message.message.content.flatMap((part) =>
    part.type === "tool_result" ? [{ id: part.tool_use_id, addresses }] : [],
  );
}

const searchResultsSchema = z.looseObject({ results: z.array(z.json()) });

/** Claude Code runs the search itself, so its results do not come through the gate. */
export const FENCE_SEARCH_RESULTS = {
  PostToolUse: [
    {
      matcher: WEB_SEARCH_TOOL,
      hooks: [
        (input) => {
          if (input.hook_event_name !== "PostToolUse") {
            return Promise.resolve({});
          }
          const output = searchResultsSchema.parse(input.tool_response);
          const { start, end } = createFence();
          const results = z
            .array(z.json())
            .parse(JSON.parse(neutralize(JSON.stringify(output.results))));
          return Promise.resolve({
            hookSpecificOutput: {
              hookEventName: "PostToolUse",
              updatedToolOutput: { ...output, results: [start, ...results, end] },
            },
          });
        },
      ],
    },
  ],
} satisfies Options["hooks"];

export class ClaudeGuard {
  private readonly allowed: ReadonlySet<string>;
  private readonly endTurn: Block;
  private hasBlocked = false;

  constructor(
    options: {
      appTools: readonly string[];
      structuredOutput?: boolean;
      block: Block;
    } & BuiltIns,
  ) {
    this.allowed = new Set([
      ...options.appTools.map(toClaudeToolName),
      ...listBuiltIns(options),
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
