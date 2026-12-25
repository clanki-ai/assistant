import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { ReadableStream } from "node:stream/web";

import { getSessionInfo, query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKResultMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { AiError } from "../errors.ts";
import { Session } from "../session.ts";
import type { Turn } from "../session.ts";
import { toJsonSchema } from "../tool-schema.ts";
import type { AgentTool, AiProvider, SessionOptions, UserMessage } from "../types.ts";
import {
  ClaudeGuard,
  LOCKDOWN_ENVIRONMENT,
  LOCKDOWN_OPTIONS,
  SERVER_NAME,
  toAppToolName,
} from "./lockdown.ts";
import {
  createClaudeEnvironment,
  openClaude,
  readClaudeStatus,
  signInToClaude,
  signOutOfClaude,
} from "./program.ts";

export type ClaudeOptions = {
  /** Holds the empty folder that the agent runs in. Sessions are tied to its path. */
  dataDirectory: string;
  /** Uses this key instead of the account that Claude Code is signed in to. */
  apiKey?: string;
  /** Path of the `claude` program, when it should not be looked up. */
  program?: string;
  /** Extra environment for the program. */
  env?: Record<string, string>;
};

/** Tells which tool call of the model a request to our server belongs to. */
const callMetaSchema = z.object({ "claudecode/toolUseId": z.string() });

/** Serves the app's tools to Claude Code, inside this process. */
function createToolServer(tools: ReadonlyArray<AgentTool>, turn: Turn) {
  const instance = new McpServer(
    { name: SERVER_NAME, version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  instance.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: { ...toJsonSchema(tool.inputSchema), type: "object" as const },
      _meta: { "anthropic/alwaysLoad": true },
    })),
  }));
  instance.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { _meta: meta } = params;
    const { text, isError } = await turn.gate.run({
      id: callMetaSchema.safeParse(meta).data?.["claudecode/toolUseId"],
      name: params.name,
      args: params.arguments ?? {},
    });
    return { content: [{ type: "text", text }], isError };
  });

  return { type: "sdk" as const, name: SERVER_NAME, instance };
}

async function* toPrompt({ text, images = [] }: UserMessage): AsyncGenerator<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map(({ data, mimeType }) => ({
          type: "image" as const,
          source: { type: "base64" as const, media_type: mimeType, data },
        })),
        { type: "text", text },
      ],
    },
  };
}

/** Claude, by running the user's own Claude Code through Anthropic's Agent SDK. */
export function createClaudeProvider(options: ClaudeOptions): AiProvider {
  const { apiKey } = options;

  const open = () =>
    openClaude({
      path: options.program,
      env: createClaudeEnvironment({
        CLAUDE_AGENT_SDK_CLIENT_APP: "clanki",
        ...(apiKey ? { ANTHROPIC_API_KEY: apiKey } : {}),
        ...options.env,
        ...LOCKDOWN_ENVIRONMENT,
      }),
    });

  /** The options that every run has. */
  const prepare = async (model: string | undefined) => {
    const { path, env } = await open();
    const cwd = join(options.dataDirectory, "claude", "workspace");
    await mkdir(cwd, { recursive: true, mode: 0o700 });
    return {
      ...LOCKDOWN_OPTIONS,
      pathToClaudeCodeExecutable: path,
      env,
      cwd,
      ...(model ? { model } : {}),
    } satisfies Options;
  };

  /** Runs Claude Code until it has answered and exited. */
  const run = async (input: {
    message: UserMessage;
    options: Options;
    guard: ClaudeGuard;
    signal: AbortSignal;
    onText?: Turn["onText"];
    onReasoning?: Turn["onReasoning"];
  }): Promise<SDKResultMessage & { subtype: "success" }> => {
    const { guard, signal } = input;
    signal.throwIfAborted();
    const abortController = new AbortController();
    const abort = () => abortController.abort();
    signal.addEventListener("abort", abort, { once: true });

    let result: SDKResultMessage | undefined;
    let signedOut = false;
    const messages = query({
      prompt: toPrompt(input.message),
      options: { ...input.options, hooks: guard.hooks, abortController },
    });
    try {
      for await (const message of messages) {
        guard.checkMessage(message);
        signal.throwIfAborted();
        if (message.type === "stream_event" && message.event.type === "content_block_delta") {
          const { delta } = message.event;
          if (delta.type === "text_delta") {
            input.onText?.(delta.text);
          } else if (delta.type === "thinking_delta" && delta.thinking) {
            input.onReasoning?.(delta.thinking);
          }
        } else if (message.type === "assistant") {
          signedOut ||= message.error === "authentication_failed";
        } else if (message.type === "result") {
          result = message;
        } else if (message.type === "system" && message.subtype === "api_retry") {
          // Claude Code goes on trying, for hours in the case of a limit.
          if (message.usage_limit) {
            const reset = new Date(message.usage_limit.resets_at * 1000);
            throw new AiError(
              "failed",
              `Your Claude plan reached its usage limit, until ${reset.toISOString()}.`,
            );
          }
          // The first retry can work, with a renewed sign-in.
          if (message.error === "authentication_failed" && message.attempt > 1) {
            signedOut = true;
            break;
          }
        }
      }
    } catch (error) {
      if (!signedOut) {
        throw error;
      }
    } finally {
      signal.removeEventListener("abort", abort);
      messages.close();
    }
    signal.throwIfAborted();

    if (signedOut) {
      throw new AiError(
        "sign-in-required",
        apiKey
          ? "Anthropic refused the API key."
          : "Claude Code is not signed in on the server, or its sign-in expired.",
      );
    }
    if (result?.subtype !== "success" || result.is_error) {
      const reason = result?.subtype === "success" ? result.result : result?.errors.join(" ");
      throw new AiError("failed", `Claude could not finish: ${reason ?? "no answer"}`);
    }
    return result;
  };

  return {
    displayName: "Claude",
    sharesSignIn: true,

    async status() {
      try {
        const program = await open();
        return apiKey ? { state: "ready", account: "API key" } : await readClaudeStatus(program);
      } catch (error) {
        if (error instanceof AiError && error.code === "unavailable") {
          return { state: "unavailable", message: error.message };
        }
        throw error;
      }
    },
    signIn: async (signIn) => signInToClaude(await open(), signIn),
    signOut: async () => signOutOfClaude(await open()),

    async models() {
      const abortController = new AbortController();
      // Starts the program without a message, so without a call to a model.
      const idle = query({
        prompt: new ReadableStream<SDKUserMessage>(),
        options: { ...(await prepare(undefined)), persistSession: false, abortController },
      });
      try {
        const models = await idle.supportedModels();
        return models.map(({ value, displayName }) => ({ id: value, name: displayName }));
      } finally {
        abortController.abort();
        idle.close();
      }
    },

    openSession(session: SessionOptions) {
      const id = z.uuid().parse(session.resume ?? randomUUID());
      const { tools } = session;
      let isNew = session.resume === undefined;

      return new Session({
        id,
        vendor: "Claude",
        options: session,
        runTurn: async (turn) => {
          const base = await prepare(session.model);
          const exists = (await getSessionInfo(id, { dir: base.cwd })) !== undefined;
          if (!exists && !isNew) {
            throw new AiError("session-lost", "Claude Code no longer has this conversation.");
          }

          const guard = new ClaudeGuard({
            appTools: tools.map(({ name }) => name),
            block: turn.block,
          });
          await run({
            message: turn.message,
            guard,
            signal: turn.signal,
            onText: turn.onText,
            onReasoning: turn.onReasoning,
            options: {
              ...base,
              ...(exists ? { resume: id } : { sessionId: id }),
              systemPrompt: session.systemPrompt,
              ...(session.maxSteps ? { maxTurns: session.maxSteps } : {}),
              includePartialMessages: true,
              thinking: { type: "adaptive", display: "summarized" },
              mcpServers: { [SERVER_NAME]: createToolServer(tools, turn) },
              // Only a first check: the gate asks again when our server gets the call.
              canUseTool: async (claudeName, args, { toolUseID }) => {
                const name = toAppToolName(claudeName);
                if (name === undefined) {
                  guard.checkTool(claudeName);
                  return { behavior: "deny", message: "Not available.", interrupt: true };
                }
                const answer = await turn.gate.authorize({ id: toolUseID, name, args });
                return "refused" in answer
                  ? { behavior: "deny", message: answer.refused }
                  : { behavior: "allow" };
              },
            },
          });
          isNew = false;
        },
      });
    },

    async generate({ systemPrompt, prompt, schema, model, signal }) {
      // Claude Code refuses a schema that names its dialect.
      const { $schema: _, ...plainSchema } = schema;
      const violation = new AbortController();
      const guard = new ClaudeGuard({
        appTools: [],
        structuredOutput: true,
        block: (error) => violation.abort(error),
      });
      const result = await run({
        message: { text: prompt },
        guard,
        signal: signal ? AbortSignal.any([signal, violation.signal]) : violation.signal,
        options: {
          ...(await prepare(model)),
          systemPrompt,
          persistSession: false,
          permissionPrompts: "none",
          outputFormat: { type: "json_schema", schema: plainSchema },
        },
      }).catch((error: unknown) => {
        violation.signal.throwIfAborted();
        throw error;
      });
      if (result.structured_output === undefined) {
        throw new AiError("failed", "Claude did not answer in the requested shape.");
      }
      return result.structured_output;
    },
  };
}
