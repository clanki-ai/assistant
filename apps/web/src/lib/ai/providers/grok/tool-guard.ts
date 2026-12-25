import { z } from "zod";

import { AiContainmentError } from "../types.ts";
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
 * Ends a run in which the model uses a tool that is not the app's.
 *
 * The vendor's backend decides which tools the model gets, and can run some
 * itself, such as web search. The SDK leaves those out of its events, and
 * approves them without asking. But it saves every message of the model in the
 * store, so they are checked there. A tool that runs at the vendor may have run
 * by then: this keeps it from going unnoticed, not from happening.
 */
export class ToolGuard {
  private readonly controller = new AbortController();
  private readonly checkedCalls = new Set<string>();
  private readonly appTools: ReadonlySet<string>;
  private reportedCalls = 0;

  constructor(appTools: ReadonlySet<string>) {
    this.appTools = appTools;
  }

  /** Aborts at the first violation, with the error as its reason. */
  get signal() {
    return this.controller.signal;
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
        create: (input) => {
          this.checkSaved(input.data);
          return checkpoints.create(input);
        },
        update: (input) => {
          this.checkSaved(input.data);
          return checkpoints.update(input);
        },
      },
    };
  }

  checkUpdate(update: InteractionUpdate) {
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
  }

  /** Call when the run is over and everything is saved. */
  assertAllChecked() {
    if (this.reportedCalls > this.checkedCalls.size) {
      this.block("unknown tool");
    }
    this.signal.throwIfAborted();
  }

  private block(tool: string) {
    this.controller.abort(
      new AiContainmentError(
        `Grok used a tool that this app did not give it (${tool}), so the run was stopped.`,
      ),
    );
  }

  /**
   * Messages are saved as JSON, everything else in the SDK's binary format. That
   * never starts with a bracket, so such data has to be a message we can read.
   */
  private checkSaved(data: Uint8Array) {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(data));
    } catch {
      if (data[0] === "{".charCodeAt(0) || data[0] === "[".charCodeAt(0)) {
        this.block("unreadable message");
      }
      return;
    }
    if (typeof json !== "object") {
      return;
    }

    const message = messageSchema.safeParse(json).data;
    if (!message) {
      this.block("unreadable message");
      return;
    }
    if (typeof message.content === "string") {
      return;
    }

    for (const part of message.content) {
      if (message.role !== "assistant") {
        // These are the input of the model, which has other types, such as images.
        if (part.type === "tool-call") {
          this.block(`tool call by ${message.role}`);
        }
      } else if (part.type === "tool-call") {
        this.checkCall(part);
      } else if (!["text", "reasoning", "redacted-reasoning"].includes(part.type)) {
        this.block(part.type);
      }
    }
  }

  private checkCall(part: unknown) {
    const call = toolCallSchema.safeParse(part).data;
    if (!call) {
      this.block("unknown tool");
      return;
    }
    this.checkedCalls.add(call.toolCallId);

    if (DISCOVERY_TOOLS.has(call.toolName)) {
      return;
    }
    const target = CALL_TOOLS.has(call.toolName) ? callArgsSchema.safeParse(call.args).data : null;
    if (!target || !this.appTools.has(target.toolName)) {
      this.block(call.toolName);
    }
  }
}
