import { randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { ReadableStream } from "node:stream/web";

import { deleteSession, getSessionMessages, query } from "@anthropic-ai/claude-agent-sdk";
import type {
  ModelInfo,
  Options,
  SDKResultMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { AiError } from "../errors.ts";
import { Session } from "../session.ts";
import type { Turn } from "../session.ts";
import { toJsonSchema } from "../tool-schema.ts";
import type {
  AgentTool,
  AiProvider,
  ProviderModel,
  SessionOptions,
  UserMessage,
} from "../types.ts";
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
  /** Path of the `claude` program, when it should not be looked up. */
  program?: string;
  /** Extra environment for the program. */
  env?: Record<string, string>;
};

const notFoundSchema = z.union([
  z.object({ code: z.literal("SESSION_NOT_FOUND") }),
  z.object({ message: z.string().regex(/^Session \S+ not found/) }),
]);
const isSessionNotFound = (error: unknown) => notFoundSchema.safeParse(error).success;

/** The SDK also says "not found" when it may not look, and then the transcript may still exist. */
async function checkTranscriptsReadable(): Promise<void> {
  const configured = process.env.CLAUDE_CONFIG_DIR?.trim();
  const config = (configured === "" ? undefined : configured) ?? join(homedir(), ".claude");
  try {
    await readdir(join(config, "projects"));
  } catch (error) {
    if (!z.object({ code: z.literal("ENOENT") }).safeParse(error).success) {
      throw error;
    }
  }
}

/** Tells which tool call of the model a request to our server belongs to. */
const callMetaSchema = z.object({ "claudecode/toolUseId": z.string() });

/** Serves the app's tools to Claude Code, inside this process. */
function createToolServer(tools: readonly AgentTool[], turn: Turn) {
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

// oxlint-disable-next-line typescript/require-await -- the SDK takes an async iterable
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

/** Runs Claude Code until it has answered and exited. */
async function run(input: {
  message: UserMessage;
  options: Options;
  guard: ClaudeGuard;
  signal: AbortSignal;
  onText?: Turn["onText"];
  onReasoning?: Turn["onReasoning"];
}): Promise<SDKResultMessage & { subtype: "success" }> {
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
      "Claude Code is not signed in on the server, or its sign-in expired.",
    );
  }
  if (result?.subtype !== "success" || result.is_error) {
    const reason = result?.subtype === "success" ? result.result : result?.errors.join(" ");
    throw new AiError(
      "failed",
      result?.subtype === "error_max_turns"
        ? "Claude stopped, because the answer took too many steps."
        : "Claude could not finish this answer.",
      { cause: new Error(reason ?? "Claude Code ended without a result.") },
    );
  }
  return result;
}

/**
 * Claude Code lists its default as a model of its own, next to the one that it stands for.
 *
 * @internal Exported for its tests.
 */
export function toProviderModels(
  models: ReadonlyArray<Pick<ModelInfo, "value" | "displayName" | "resolvedModel">>,
): ProviderModel[] {
  const fallback = models.find(({ value }) => value === "default");
  const others = models.filter((model) => model !== fallback);
  const target = others.find(
    ({ resolvedModel }) => resolvedModel !== undefined && resolvedModel === fallback?.resolvedModel,
  );
  const listed = fallback && !target ? [fallback, ...others] : others;
  return listed.map((model) => ({
    id: model.value,
    name: model === fallback ? (model.resolvedModel ?? model.displayName) : model.displayName,
    isDefault: model === (target ?? fallback),
  }));
}

/** Claude, by running the user's own Claude Code through Anthropic's Agent SDK. */
export function createClaudeProvider(options: ClaudeOptions): AiProvider {
  const open = () =>
    openClaude({
      path: options.program,
      env: createClaudeEnvironment({
        CLAUDE_AGENT_SDK_CLIENT_APP: "clanki",
        ...options.env,
        ...LOCKDOWN_ENVIRONMENT,
      }),
    });

  const getWorkspace = () => join(options.dataDirectory, "claude", "workspace");

  /** The options that every run has. */
  const prepare = async (model: string | undefined) => {
    const { path, env } = await open();
    const cwd = getWorkspace();
    await mkdir(cwd, { recursive: true, mode: 0o700 });
    return {
      ...LOCKDOWN_OPTIONS,
      pathToClaudeCodeExecutable: path,
      env,
      cwd,
      ...(model ? { model } : {}),
    } satisfies Options;
  };

  return {
    displayName: "Claude",
    sharesSignIn: true,
    needsSignInCode: true,

    async status() {
      try {
        return await readClaudeStatus(await open());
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
        return toProviderModels(await idle.supportedModels());
      } finally {
        abortController.abort();
        idle.close();
      }
    },

    openSession(session: SessionOptions) {
      const id = z.uuid().parse(session.id ?? randomUUID());
      const { tools } = session;
      // `getSessionInfo()` misses conversations that it cannot summarize, such as one about HTML.
      const exists = async () => {
        const first = { dir: getWorkspace(), limit: 1, includeSystemMessages: true };
        return (await getSessionMessages(id, first)).length > 0;
      };

      return new Session({
        id,
        vendor: "Claude",
        options: session,
        exists,
        runTurn: async (turn) => {
          const base = await prepare(session.model);
          const isSaved = await exists();
          if (!isSaved && turn.mustExist) {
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
              ...(isSaved ? { resume: id } : { sessionId: id }),
              systemPrompt: session.systemPrompt,
              ...(session.maxSteps !== undefined && session.maxSteps !== 0
                ? { maxTurns: session.maxSteps }
                : {}),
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
        },
      });
    },

    async deleteSession(id) {
      try {
        // In every folder, because the workspace had another path if the data was moved.
        await deleteSession(z.uuid().parse(id));
      } catch (error) {
        if (!isSessionNotFound(error)) {
          throw error;
        }
        await checkTranscriptsReadable();
      }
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
