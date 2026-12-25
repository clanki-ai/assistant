import { isDeepStrictEqual } from "node:util";

import { EventType, type ChatMiddleware, type StreamChunk, type Tool } from "@tanstack/ai";
import { and, eq, inArray, lt } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "#/db/index.ts";
import { chatToolCalls } from "#/db/schema.ts";
import type { AiTextAdapter } from "#/lib/ai/providers/types.ts";

const KEEP_FOR_MS = 30 * 24 * 60 * 60_000;

/** `chat()` names an approval after the call it is for. */
const APPROVAL_PREFIX = "approval_";

const messageSchema = z.object({ parts: z.array(z.unknown()) });
const deniedCallSchema = z.object({
  type: z.literal("tool-call"),
  approval: z.object({ id: z.string().startsWith(APPROVAL_PREFIX), approved: z.literal(false) }),
});

function refuse(message: string) {
  return { type: "skip" as const, result: { error: { code: "tool_call_refused", message } } };
}

function parseArguments(json: string): unknown {
  return JSON.parse(json.trim() || "{}");
}

/**
 * Records the tool calls of the model, so each one runs at most once and only
 * as the model wrote it. The browser sends the history with every request, and
 * `chat()` runs any call in there that has no result yet, so without this a
 * request could make up calls and approvals, or repeat them.
 */
export class ToolCallLog {
  private readonly userId: string;

  constructor(userId: string) {
    this.userId = userId;
  }

  /** Records calls from the model's own output, the only place a new call can come from. */
  watchAdapter(adapter: AiTextAdapter): AiTextAdapter {
    const chatStream = adapter.chatStream.bind(adapter);
    adapter.chatStream = (options) => this.recordCalls(chatStream(options));
    return adapter;
  }

  /** Saves results where the tool runs, because the stream may be closed by then. */
  watchTools(tools: ReadonlyArray<Tool>): Array<Tool> {
    return tools.map((tool) => {
      const { execute } = tool;
      if (!execute) {
        return tool;
      }
      return {
        ...tool,
        execute: async (args, context) => {
          const id = context?.toolCallId ?? "";
          try {
            const result: unknown = await execute(args, context);
            await this.saveResult(id, result);
            return result;
          } catch (error) {
            await this.saveResult(id, {
              error: error instanceof Error ? error.message : "Unknown error",
            });
            throw error;
          }
        },
      };
    });
  }

  /** `chat()` answers a denied call itself, so it has to be closed before that. */
  async recordDenials(messages: ReadonlyArray<object>): Promise<void> {
    const denied = messages
      .flatMap((message) => messageSchema.safeParse(message).data?.parts ?? [])
      .flatMap((part) => deniedCallSchema.safeParse(part).data ?? [])
      .map(({ approval }) => approval.id.slice(APPROVAL_PREFIX.length));
    if (denied.length > 0) {
      await getDb()
        .update(chatToolCalls)
        .set({ status: "denied" })
        .where(and(this.ownCalls(denied), eq(chatToolCalls.status, "issued")));
    }
  }

  /** Decides on every call that is about to run, from this request or an earlier one. */
  readonly middleware: ChatMiddleware = {
    name: "tool-call-log",
    onBeforeToolCall: async (_, { toolCall }) => {
      const db = getDb();
      const own = this.ownCalls([toolCall.id]);

      const call = await db.select().from(chatToolCalls).where(own).get();
      if (!call) {
        return refuse("The assistant did not make this call, or it is too old to run.");
      }
      if (
        call.toolName !== toolCall.function.name ||
        !isDeepStrictEqual(
          parseArguments(call.arguments),
          parseArguments(toolCall.function.arguments),
        )
      ) {
        return refuse("This call was changed after the assistant made it.");
      }

      const claimed = await db
        .update(chatToolCalls)
        .set({ status: "running" })
        .where(and(own, eq(chatToolCalls.status, "issued")))
        .returning({ id: chatToolCalls.id });
      if (claimed.length > 0) {
        return { type: "transformArgs", args: parseArguments(call.arguments) };
      }

      const used = await db.select().from(chatToolCalls).where(own).get();
      if (used?.status === "done" && used.result !== null) {
        return { type: "skip", result: JSON.parse(used.result) };
      }
      return refuse(
        used?.status === "denied"
          ? "The user already declined this call."
          : "This call was already started and its result is unknown. Check whether it took effect before trying again.",
      );
    },
  };

  private async *recordCalls(stream: AsyncIterable<StreamChunk>): AsyncIterable<StreamChunk> {
    const calls = new Map<string, { toolName: string; arguments: string }>();
    for await (const chunk of stream) {
      if (chunk.type === EventType.TOOL_CALL_START) {
        calls.set(chunk.toolCallId, { toolName: chunk.toolCallName, arguments: "" });
      } else if (chunk.type === EventType.TOOL_CALL_ARGS) {
        const call = calls.get(chunk.toolCallId);
        if (call) {
          call.arguments += chunk.delta;
        }
      } else if (chunk.type === EventType.TOOL_CALL_END) {
        const call = calls.get(chunk.toolCallId);
        if (call) {
          await this.recordCall(chunk.toolCallId, call);
        }
      }
      yield chunk;
    }
  }

  private async recordCall(id: string, call: { toolName: string; arguments: string }) {
    const db = getDb();
    await db.batch([
      db
        .delete(chatToolCalls)
        .where(lt(chatToolCalls.createdAt, new Date(Date.now() - KEEP_FOR_MS))),
      db.insert(chatToolCalls).values({ id, userId: this.userId, ...call }),
    ]);
  }

  private async saveResult(id: string, result: unknown) {
    await getDb()
      .update(chatToolCalls)
      .set({ status: "done", result: JSON.stringify(result ?? null) })
      .where(this.ownCalls([id]));
  }

  private ownCalls(ids: Array<string>) {
    return and(inArray(chatToolCalls.id, ids), eq(chatToolCalls.userId, this.userId));
  }
}
