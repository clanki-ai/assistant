import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { ReadableStream } from "node:stream/web";

import { getSessionMessages, query } from "@anthropic-ai/claude-agent-sdk";
import type {
  CanUseTool,
  ModelInfo,
  Options,
  SDKMessage,
  SDKResultMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { z } from "zod";

import {
  type AiError,
  LimitReached,
  ProviderFailed,
  ProviderUnavailable,
  SessionLost,
  SignInRequired,
  StepLimitReached,
} from "../errors.ts";
import type { ProviderSetup, ProviderStatus } from "@clanki/contracts/providers/status";
import { answerOnce } from "../generate.ts";
import { createSession } from "../session.ts";
import type { Turn } from "../session.ts";
import { reportUnavailable } from "../status.ts";
import type {
  AgentTool,
  AiProvider,
  ProviderModel,
  SessionOptions,
  UserMessage,
} from "../types.ts";
import { parseClaudeLimits } from "./limits.ts";
import {
  allowBuiltIns,
  ClaudeGuard,
  findSearchResults,
  findWebSearches,
  LOCKDOWN_ENVIRONMENT,
  LOCKDOWN_OPTIONS,
  QUESTION_TOOL,
  SERVER_NAME,
  toAppToolName,
} from "./lockdown.ts";
import { runInstaller } from "./install.ts";
import { askThroughClaude } from "./questions.ts";
import { endProcess, endsInTime } from "./process.ts";
import {
  CLAUDE_SIGN_IN_METHODS,
  createClaudeEnvironment,
  openClaude,
  readClaudeStatus,
  signInToClaude,
  signOutOfClaude,
} from "./program.ts";

export type ClaudeOptions = {
  /** Sessions are tied to this path. */
  dataDirectory: string;
  program?: string;
  env?: Record<string, string>;
};

const MAX_ERROR_OUTPUT = 2_000;
/** Next to the button that does it. */
const SETUP_MESSAGES = {
  install:
    "You need a paid Claude plan or an Anthropic Console account. This installs Claude Code, a free program from Anthropic, on the computer that runs Clanki.",
  update: "Claude Code on the computer that runs Clanki is too old.",
} satisfies Record<ProviderSetup, string>;
const LIMITS_LIMIT = "15 seconds";

const callMetaSchema = z.object({ "claudecode/toolUseId": z.string() });

function createToolServer(tools: readonly AgentTool[], turn: Turn) {
  const instance = new McpServer(
    { name: SERVER_NAME, version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  instance.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: {
        ...tool.inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" }),
        type: "object" as const,
      },
      _meta: { "anthropic/alwaysLoad": true },
    })),
  }));
  const endingTools = new Set(tools.flatMap(({ name, endsTurn }) => (endsTurn ? [name] : [])));
  instance.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { _meta: meta } = params;
    const { text, isError } = await turn.gate.run({
      id: callMetaSchema.safeParse(meta).data?.["claudecode/toolUseId"],
      name: params.name,
      args: params.arguments ?? {},
    });
    return {
      content: [{ type: "text", text }],
      isError,
      // Otherwise Claude Code asks the model for a text that the user can see when it wrote none.
      ...(endingTools.has(params.name) && !isError && { _meta: { "claude/endTurn": true } }),
    };
  });

  return { type: "sdk" as const, name: SERVER_NAME, instance };
}

/** Only a first check: the gate asks again when our server gets the call. */
const createPermissionCheck =
  (turn: Turn, guard: ClaudeGuard): CanUseTool =>
  async (claudeName, args, { toolUseID }) => {
    const name = toAppToolName(claudeName);
    if (name === undefined) {
      return guard.checkTool(claudeName)
        ? { behavior: "allow" }
        : { behavior: "deny", message: "Not available.", interrupt: true };
    }
    const answer = await turn.gate.authorize({ id: toolUseID, name, args });
    return "refused" in answer
      ? { behavior: "deny", message: answer.refused }
      : { behavior: "allow" };
  };

// oxlint-disable-next-line typescript/require-await -- the SDK takes an async iterable
async function* toPrompt({
  text,
  images = [],
  files = [],
}: UserMessage): AsyncGenerator<SDKUserMessage> {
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
        ...files.map(({ name, mimeType, data }) => ({
          type: "document" as const,
          title: name,
          source:
            mimeType === "text/plain"
              ? {
                  type: "text" as const,
                  media_type: mimeType,
                  data: Buffer.from(data, "base64").toString("utf8"),
                }
              : { type: "base64" as const, media_type: mimeType, data },
        })),
        { type: "text", text },
      ],
    },
  };
}

/** Runs right after Claude Code compacted the conversation, also in the middle of a turn. */
const recallAfterSummary = (recall: NonNullable<Turn["recall"]>) =>
  ({
    SessionStart: [
      {
        matcher: "compact",
        hooks: [
          async () => ({
            hookSpecificOutput: {
              hookEventName: "SessionStart",
              additionalContext: await recall(),
            },
          }),
        ],
      },
    ],
  }) satisfies Options["hooks"];

const startClaude = (prompt: AsyncIterable<SDKUserMessage>, options: Options) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const abortController = new AbortController();
      const processes: ChildProcess[] = [];
      let errorOutput = "";
      const messages = query({
        prompt,
        options: {
          ...options,
          abortController,
          // The SDK would leave a process that ignores its signals running after it said it was done.
          spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
            const child = spawn(command, args, { cwd, env, stdio: "pipe", windowsHide: true });
            child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
              errorOutput = `${errorOutput}${chunk}`.slice(-MAX_ERROR_OUTPUT);
            });
            processes.push(child);
            return child;
          },
        },
      });
      return { messages, abortController, processes, errorOutput: () => errorOutput };
    }),
    Effect.fnUntraced(function* ({ messages, abortController, processes }) {
      abortController.abort();
      // Closes its input, after which Claude Code saves the conversation and exits.
      messages.close();
      for (const child of processes) {
        if (!(yield* endsInTime(child))) {
          yield* endProcess(child);
        }
      }
    }),
  );

/** Without `return()`, in which the SDK would wait 2 seconds before we can end its process. */
const onlyNext = (messages: AsyncIterable<SDKMessage>): AsyncIterable<SDKMessage> => ({
  [Symbol.asyncIterator]: () => {
    const iterator = messages[Symbol.asyncIterator]();
    return { next: () => iterator.next() };
  },
});

const signedOutError = () =>
  new SignInRequired(
    "Claude is not signed in, or its sign-in expired. Sign in under AI in Settings.",
  );

const run = Effect.fn("runClaude")(function* (input: {
  message: UserMessage;
  options: Options;
  guard: ClaudeGuard;
  onText?: Turn["onText"];
  onReasoning?: Turn["onReasoning"];
  onWebSearch?: Turn["onWebSearch"];
  onSearchResults?: Turn["onSearchResults"];
}) {
  const { guard } = input;
  const seen: { signedOut: boolean; result?: SDKResultMessage } = { signedOut: false };

  const follow = (message: SDKMessage): Effect.Effect<void, AiError> => {
    if (!guard.checkMessage(message)) {
      // The guard has ended this, so what follows does not count.
      return Effect.never;
    }
    if (message.type === "stream_event" && message.event.type === "content_block_delta") {
      const { delta } = message.event;
      if (delta.type === "text_delta") {
        input.onText?.(delta.text);
      } else if (delta.type === "thinking_delta" && delta.thinking) {
        input.onReasoning?.(delta.thinking);
      }
    } else if (message.type === "assistant") {
      seen.signedOut ||= message.error === "authentication_failed";
      const { onWebSearch } = input;
      if (onWebSearch) {
        return Effect.forEach(
          findWebSearches(message),
          (search) => Effect.promise(() => onWebSearch(search)),
          { discard: true },
        );
      }
    } else if (message.type === "user") {
      const { onSearchResults } = input;
      if (onSearchResults) {
        return Effect.forEach(
          findSearchResults(message),
          (results) => Effect.promise(() => onSearchResults(results)),
          { discard: true },
        );
      }
    } else if (message.type === "result") {
      seen.result = message;
    } else if (message.type === "system" && message.subtype === "api_retry") {
      // Claude Code goes on trying, for hours in the case of a limit.
      if (message.usage_limit) {
        const resetsAt = new Date(message.usage_limit.resets_at * 1000);
        return Effect.fail(new LimitReached("Claude", resetsAt));
      }
      // The first retry can work, with a renewed sign-in.
      if (message.error === "authentication_failed" && message.attempt > 1) {
        return Effect.fail(signedOutError());
      }
    }
    return Effect.void;
  };

  const findKnownError = () => {
    if (seen.signedOut) {
      return signedOutError();
    }
    return seen.result?.subtype === "error_max_turns" ? new StepLimitReached("Claude") : undefined;
  };

  const { messages, errorOutput } = yield* startClaude(toPrompt(input.message), {
    ...input.options,
    hooks: { ...input.options.hooks, ...guard.hooks },
  });
  // The SDK also throws after a result that is an error.
  yield* Stream.fromAsyncIterable(
    onlyNext(messages),
    (cause) =>
      findKnownError() ??
      new ProviderFailed("Claude could not finish this answer.", {
        cause: new Error(`Claude Code printed: ${errorOutput() || "nothing"}`, { cause }),
      }),
  ).pipe(Stream.runForEach((message) => Effect.suspend(() => follow(message))));

  const knownError = findKnownError();
  if (knownError) {
    return yield* Effect.fail(knownError);
  }
  const { result } = seen;
  if (result?.subtype !== "success" || result.is_error) {
    const reason = result?.subtype === "success" ? result.result : result?.errors.join(" ");
    return yield* Effect.fail(
      new ProviderFailed("Claude could not finish this answer.", {
        cause: new Error(reason ?? "Claude Code ended without a result."),
      }),
    );
  }
  return result;
}, Effect.scoped);

/** Claude Code names a model without its version, such as "Opus" for `claude-opus-4-8`. */
function nameModel(
  { displayName, resolvedModel }: Pick<ModelInfo, "displayName" | "resolvedModel">,
  isFallback: boolean,
): string {
  const [id, family, major, minor] =
    resolvedModel?.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?!\d)/) ?? [];
  if (!resolvedModel || !id || !family || !major) {
    return isFallback ? (resolvedModel ?? displayName) : displayName;
  }
  const version = minor ? `${major}.${minor}` : major;
  if (isFallback) {
    return resolvedModel.replace(id, `${family[0]?.toUpperCase()}${family.slice(1)} ${version}`);
  }
  return displayName.replace(new RegExp(`\\b${family}\\b(?! \\d)`, "i"), `$& ${version}`);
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
    name: nameModel(model, model === fallback),
    isDefault: model === (target ?? fallback),
  }));
}

export function createClaudeProvider(options: ClaudeOptions): AiProvider {
  const open = Effect.suspend(() =>
    openClaude({
      path: options.program,
      env: createClaudeEnvironment({
        CLAUDE_AGENT_SDK_CLIENT_APP: "clanki",
        ...options.env,
        ...LOCKDOWN_ENVIRONMENT,
      }),
    }),
  );

  const workspace = join(options.dataDirectory, "claude", "workspace");

  const prepare = Effect.fnUntraced(function* (model: string | undefined) {
    const { path, env } = yield* open;
    yield* Effect.promise(() => mkdir(workspace, { recursive: true, mode: 0o700 }));
    return {
      ...LOCKDOWN_OPTIONS,
      pathToClaudeCodeExecutable: path,
      env,
      cwd: workspace,
      ...(model ? { model } : {}),
    } satisfies Options;
  });

  /** So without a call to a model. */
  const startWithoutMessage = Effect.gen(function* () {
    return yield* startClaude(new ReadableStream<SDKUserMessage>(), {
      ...(yield* prepare(undefined)),
      persistSession: false,
    });
  });

  return {
    displayName: "Claude",
    sharesSignIn: true,
    fileTypes: ["application/pdf", "text/plain"],
    needsSignInCode: true,
    signInMethods: CLAUDE_SIGN_IN_METHODS,

    status: open.pipe(
      Effect.flatMap(readClaudeStatus),
      Effect.catchTag("ProviderUnavailable", (error) =>
        error.setup
          ? Effect.succeed<ProviderStatus>({
              state: "unavailable",
              message: SETUP_MESSAGES[error.setup],
              setup: error.setup,
            })
          : reportUnavailable(error),
      ),
    ),
    install: open.pipe(
      Effect.catchIf(
        (error) => error.setup !== undefined,
        () => Effect.andThen(runInstaller, open),
      ),
      Effect.asVoid,
    ),
    signIn: (signIn) => Effect.flatMap(open, (program) => signInToClaude(program, signIn)),
    signOut: Effect.flatMap(open, signOutOfClaude),

    models: Effect.gen(function* () {
      const { messages } = yield* startWithoutMessage;
      return toProviderModels(yield* Effect.promise(() => messages.supportedModels()));
    }).pipe(Effect.scoped),

    limits: Effect.gen(function* () {
      const { messages } = yield* startWithoutMessage;
      const usage = yield* Effect.promise(() =>
        messages.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      ).pipe(
        Effect.timeoutOrElse({
          duration: LIMITS_LIMIT,
          orElse: () =>
            Effect.fail(new ProviderUnavailable("Claude Code did not give the limits in time.")),
        }),
      );
      const limits = parseClaudeLimits(usage);
      return (
        limits ??
        (yield* Effect.fail(new ProviderUnavailable("Claude Code could not get the limits.")))
      );
    }).pipe(Effect.scoped),

    openSession(session: SessionOptions) {
      const id = z.uuid().parse(session.id ?? randomUUID());
      const { tools, webSearch = false, questions = false } = session;
      // `getSessionInfo()` misses conversations that it cannot summarize, such as one about HTML.
      const exists = Effect.promise(async () => {
        const first = { dir: workspace, limit: 1, includeSystemMessages: true };
        return (await getSessionMessages(id, first)).length > 0;
      });

      const runTurn = Effect.fnUntraced(function* (turn: Turn) {
        const base = yield* prepare(session.model);
        const isSaved = yield* exists;
        if (!isSaved && turn.mustExist) {
          return yield* Effect.fail(
            new SessionLost("Claude Code no longer has this conversation."),
          );
        }

        const guard = new ClaudeGuard({
          appTools: tools.map(({ name }) => name),
          webSearch,
          questions,
          block: turn.block,
        });
        const checkPermission = createPermissionCheck(turn, guard);
        yield* run({
          message: turn.message,
          guard,
          onText: turn.onText,
          onReasoning: turn.onReasoning,
          onWebSearch: turn.onWebSearch,
          onSearchResults: turn.onSearchResults,
          options: {
            ...base,
            ...allowBuiltIns({ webSearch, questions }),
            ...(isSaved ? { resume: id } : { sessionId: id }),
            // Otherwise Claude Code goes on with the prompt of the first turn, until it compacts.
            systemPrompt: { type: "custom", prompt: session.systemPrompt, snapshot: false },
            ...(session.maxSteps === undefined ? {} : { maxTurns: session.maxSteps }),
            ...(turn.recall && { hooks: recallAfterSummary(turn.recall) }),
            includePartialMessages: true,
            thinking: { type: "adaptive", display: "summarized" },
            mcpServers: { [SERVER_NAME]: createToolServer(tools, turn) },
            canUseTool: (claudeName, args, context) =>
              questions && claudeName === QUESTION_TOOL
                ? askThroughClaude(turn, context.toolUseID, args)
                : checkPermission(claudeName, args, context),
          },
        });
      });

      return createSession({ id, vendor: "Claude", options: session, exists, runTurn });
    },

    generate: Effect.fnUntraced(function* (question) {
      const { systemPrompt, schema, model, tools = [], maxSteps } = question;
      // Claude Code refuses a schema that names its dialect.
      const { $schema: _, ...plainSchema } = schema;
      const result = yield* answerOnce("Claude", question, (turn) => {
        const guard = new ClaudeGuard({
          appTools: tools.map(({ name }) => name),
          structuredOutput: true,
          block: turn.block,
        });
        return Effect.flatMap(prepare(model), (base) =>
          run({
            message: turn.message,
            guard,
            options: {
              ...base,
              systemPrompt,
              persistSession: false,
              outputFormat: { type: "json_schema", schema: plainSchema },
              ...(maxSteps === undefined ? {} : { maxTurns: maxSteps }),
              ...(tools.length > 0
                ? {
                    mcpServers: { [SERVER_NAME]: createToolServer(tools, turn) },
                    canUseTool: createPermissionCheck(turn, guard),
                  }
                : { permissionPrompts: "none" }),
            },
          }),
        );
      });
      if (result?.structured_output === undefined) {
        return yield* Effect.fail(
          new ProviderFailed("Claude did not answer in the requested shape."),
        );
      }
      return result.structured_output;
    }),
  };
}
