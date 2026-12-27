import { z } from "zod";

import { foreignToolError } from "../errors.ts";
import type { Block, Turn, WebSearch } from "../session.ts";
import type { InteractionUpdate, LocalAgentStore } from "./sdk.ts";

const APP_TOOLS = "custom-user-tools";

/** Only looks up the schemas of tools the model has already been given. */
const DISCOVERY_TOOLS = new Set(["GetDynamicTools", "GetMcpTools"]);
const CALL_TOOLS = new Set(["CallDynamicTool", "CallMcpTool"]);

/** Strict, so that a call cannot name a second target, such as another tool of the vendor. */
const webSearchCallSchema = z.strictObject({
  namespace: z.literal("cursor"),
  toolName: z.literal("WebSearch"),
  arguments: z.object({ search_term: z.string() }),
});

/** Strict, so that a call cannot name a second target. */
const callFields = {
  toolName: z.string(),
  arguments: z.unknown().optional(),
  mcpDetails: z.unknown().optional(),
};
const callArgsSchema = z.union([
  z.strictObject({ namespace: z.literal(APP_TOOLS), ...callFields }),
  z.strictObject({ server: z.literal(APP_TOOLS), ...callFields }),
]);
const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.union([z.string(), z.array(z.looseObject({ type: z.string() }))]),
});
const toolCallSchema = z.strictObject({
  type: z.literal("tool-call"),
  toolCallId: z.string(),
  toolName: z.string(),
  args: z.unknown(),
  providerOptions: z.unknown().optional(),
});

type SavedCall = { id: string; search?: WebSearch };

/**
 * The backend can run tools itself, such as web search. The SDK leaves those out of its events, but
 * saves every message of the model, so they are checked and recorded from the store. Such a tool may
 * have run by then: this keeps it from going unnoticed, not from happening.
 */
export class ToolGuard {
  private readonly checkedCalls = new Set<string>();
  private readonly appTools: ReadonlySet<string>;
  private readonly blockTurn: Block;
  private readonly onWebSearch: Turn["onWebSearch"] | undefined;
  private reportedCalls = 0;
  private hasBlocked = false;

  /** Without `onWebSearch`, a search ends the turn. */
  constructor(appTools: ReadonlySet<string>, blockTurn: Block, onWebSearch?: Turn["onWebSearch"]) {
    this.appTools = appTools;
    this.blockTurn = blockTurn;
    this.onWebSearch = onWebSearch;
  }

  watchStore(store: LocalAgentStore): LocalAgentStore {
    const { agents, checkpoints, runs, runEvents } = store;
    return {
      agents,
      runs,
      runEvents,
      checkpoints: {
        get: (input) => checkpoints.get(input),
        list: (input) => checkpoints.list(input),
        delete: (input) => checkpoints.delete(input),
        create: async (input) => {
          const calls = this.checkSaved(input.data);
          // A message from an earlier turn must not count for a call that this turn reported.
          if (calls.length > 0 && (await checkpoints.get(input)) === null) {
            for (const { id, search } of calls) {
              this.checkedCalls.add(id);
              if (search) {
                await this.onWebSearch?.(search);
              }
            }
          }
          await checkpoints.create(input);
        },
        update: async (input) => {
          this.checkSaved(input.data);
          await checkpoints.update(input);
        },
      },
    };
  }

  checkUpdate(update: InteractionUpdate): boolean {
    switch (update.type) {
      case "tool-requests-listed":
        this.reportedCalls += update.callCount;
        break;
      case "tool-call-started":
      case "partial-tool-call":
      case "tool-call-completed": {
        const { toolCall } = update;
        // A partial call may not have its name yet.
        if (toolCall.type !== "mcp") {
          this.block(toolCall.type);
        } else if (toolCall.args.toolName && !this.appTools.has(toolCall.args.toolName)) {
          this.block(toolCall.args.toolName);
        }
        break;
      }
      case "tool-call-delta":
      case "shell-tool-call-delta":
      case "shell-output-delta":
        this.block(update.type);
        break;
      default:
    }
    return !this.hasBlocked;
  }

  /** Only when the run is over and everything is saved. */
  checkAllReported() {
    if (this.reportedCalls > this.checkedCalls.size) {
      this.block("unknown tool");
    }
  }

  private block(tool: string) {
    this.hasBlocked = true;
    this.blockTurn(foreignToolError("Grok", tool));
  }

  /** Only messages are JSON. The SDK's binary format never starts with a bracket. */
  private checkSaved(data: Uint8Array): SavedCall[] {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(data));
    } catch {
      if (data[0] === "{".codePointAt(0) || data[0] === "[".codePointAt(0)) {
        this.block("unreadable message");
      }
      return [];
    }
    if (typeof json !== "object") {
      return [];
    }

    const message = messageSchema.safeParse(json).data;
    if (!message) {
      this.block("unreadable message");
      return [];
    }
    if (typeof message.content === "string") {
      return [];
    }

    const calls: SavedCall[] = [];
    for (const part of message.content) {
      if (message.role !== "assistant") {
        // These are the input of the model, which has other types, such as images.
        if (part.type === "tool-call") {
          this.block(`tool call by ${message.role}`);
        }
      } else if (part.type === "tool-call") {
        calls.push(...this.checkCall(part));
      } else if (!["text", "reasoning", "redacted-reasoning"].includes(part.type)) {
        this.block(part.type);
      }
    }
    return calls;
  }

  private checkCall(part: unknown): SavedCall[] {
    const call = toolCallSchema.safeParse(part).data;
    if (!call) {
      this.block("unknown tool");
      return [];
    }

    const id = call.toolCallId;
    const search =
      this.onWebSearch && call.toolName === "CallDynamicTool"
        ? webSearchCallSchema.safeParse(call.args).data
        : undefined;
    if (search) {
      return [{ id, search: { id, query: search.arguments.search_term } }];
    }

    if (!DISCOVERY_TOOLS.has(call.toolName)) {
      const target = CALL_TOOLS.has(call.toolName)
        ? callArgsSchema.safeParse(call.args).data
        : undefined;
      if (!target || !this.appTools.has(target.toolName)) {
        this.block(call.toolName);
      }
    }
    return [{ id }];
  }
}
