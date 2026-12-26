import { z } from "zod";

import { foreignToolError } from "../errors.ts";
import type { Block } from "../session.ts";
import type { InteractionUpdate, LocalAgentStore } from "./sdk.ts";

/** The SDK's name for the group of tools that this app passes to it. */
const APP_TOOLS = "custom-user-tools";

/** Only looks up the schemas of tools the model has already been given. */
const DISCOVERY_TOOLS = new Set(["GetDynamicTools", "GetMcpTools"]);
const CALL_TOOLS = new Set(["CallDynamicTool", "CallMcpTool"]);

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

/**
 * Ends a turn in which the model uses a tool that is not the app's.
 *
 * The vendor's backend decides which tools the model gets, and can run some
 * itself, such as web search. The SDK leaves those out of its events, and
 * approves them without asking. But it saves every message of the model in the
 * store, so they are checked there. A tool that runs at the vendor may have run
 * by then: this keeps it from going unnoticed, not from happening.
 */
export class ToolGuard {
  private readonly checkedCalls = new Set<string>();
  private readonly appTools: ReadonlySet<string>;
  private readonly blockTurn: Block;
  private reportedCalls = 0;
  private hasBlocked = false;

  constructor(appTools: ReadonlySet<string>, blockTurn: Block) {
    this.appTools = appTools;
    this.blockTurn = blockTurn;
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
            for (const id of calls) {
              this.checkedCalls.add(id);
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

  /** False once anything was wrong, also before this update. */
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

  /** Call when the run is over and everything is saved. */
  checkAllReported() {
    if (this.reportedCalls > this.checkedCalls.size) {
      this.block("unknown tool");
    }
  }

  private block(tool: string) {
    this.hasBlocked = true;
    this.blockTurn(foreignToolError("Grok", tool));
  }

  /**
   * Messages are saved as JSON, everything else in the SDK's binary format. That
   * never starts with a bracket, so such data has to be a message we can read.
   * Gives the ids of the calls in the message.
   */
  private checkSaved(data: Uint8Array): string[] {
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

    const calls: string[] = [];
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

  private checkCall(part: unknown): string[] {
    const call = toolCallSchema.safeParse(part).data;
    if (!call) {
      this.block("unknown tool");
      return [];
    }

    if (!DISCOVERY_TOOLS.has(call.toolName)) {
      const target = CALL_TOOLS.has(call.toolName)
        ? callArgsSchema.safeParse(call.args).data
        : undefined;
      if (!target || !this.appTools.has(target.toolName)) {
        this.block(call.toolName);
      }
    }
    return [call.toolCallId];
  }
}
