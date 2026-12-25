import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import type { AgentRunInput, RunAgent } from "../agent-turn.ts";
import { AiSignInRequiredError } from "../types.ts";
import { ToolGuard } from "./tool-guard.ts";
import type * as Sdk from "./sdk.ts";
import type { AgentOptions, ModelSelection, RunResult, SDKCustomTool, SDKModel } from "./sdk.ts";

export type GrokSdk = typeof Sdk;

export const SIGN_IN_HINT = "Run `pnpm ai:sign-in` on the server.";

/** The SDK moves larger results to a file, which the agent has no tool to read. */
const MAX_TOOL_RESULT_BYTES = 38_000;

let runtimeDirectory: Promise<string> | undefined;

/** Keeps the SDK away from the user's own Grok Build configuration, and its transcripts here. */
function getRuntimeDirectory(sdk: GrokSdk): Promise<string> {
  runtimeDirectory ??= mkdtemp(join(tmpdir(), "ontology-grok-")).then((directory) => {
    sdk.setSdkDirectory(directory);
    process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
    return directory;
  });
  return runtimeDirectory;
}

async function withTurnDirectory<T>(
  sdk: GrokSdk,
  use: (directory: string) => Promise<T>,
): Promise<T> {
  const root = await getRuntimeDirectory(sdk);
  const turnId = randomUUID();
  const directory = join(root, turnId);
  await mkdir(join(directory, "workspace"), { recursive: true });

  try {
    return await use(directory);
  } finally {
    // Transcripts are kept per workspace, in a folder named after its path.
    const projects = join(root, "projects");
    const transcripts = await readdir(projects).catch(() => []);
    await Promise.all(
      [
        directory,
        ...transcripts.filter((name) => name.includes(turnId)).map((name) => join(projects, name)),
      ].map((path) => rm(path, { recursive: true, force: true, maxRetries: 3 })),
    );
  }
}

/** Stands for the first Grok model in the account's catalog, which is not the same for every plan. */
export const FIRST_GROK_MODEL = "grok";

/** Finds a model by id or alias, with its default settings. */
export function selectModel(models: Array<SDKModel>, requested: string): ModelSelection {
  const model =
    models.find(({ id, aliases }) => id === requested || aliases?.includes(requested)) ??
    (requested === FIRST_GROK_MODEL ? models.find(({ id }) => id.startsWith("grok")) : undefined);

  if (!model) {
    const available = models.map(({ id }) => id).join(", ") || "none";
    throw new Error(
      `The model "${requested}" is not available in your Grok account. Available: ${available}.`,
    );
  }

  const variant = model.variants?.find(({ isDefault }) => isDefault);
  return {
    id: model.id,
    ...(variant?.params.length ? { params: variant.params } : {}),
    ...(variant?.isMaxMode ? { maxMode: true } : {}),
  };
}

const jsonObjectSchema = z.record(z.string(), z.json());

function toJsonObject(value: Record<string, unknown>) {
  return jsonObjectSchema.parse(JSON.parse(JSON.stringify(value)));
}

function limitToolResult(result: string): string {
  const bytes = Buffer.from(result);
  if (bytes.byteLength <= MAX_TOOL_RESULT_BYTES) {
    return result;
  }
  return `${bytes.subarray(0, MAX_TOOL_RESULT_BYTES).toString()}\n[Result cut off here: it was too long. Ask for fewer rows or use filters.]`;
}

/**
 * Leaves the agent with nothing but the app's tools. Each layer holds on its
 * own: `tools` stops the model being offered any built-in tool, the empty `fs`
 * replaces the disk and removes the shell from this process, `onToolApproval`
 * refuses whatever still asks, and the guard ends the run if another tool shows
 * up after all.
 */
export function createAgentOptions(
  sdk: Pick<GrokSdk, "emptyFs" | "JsonlLocalAgentStore">,
  options: {
    apiKey: string;
    model: ModelSelection;
    directory: string;
    input: Pick<AgentRunInput, "tools" | "callTool">;
    guard: ToolGuard;
  },
): AgentOptions {
  const { guard } = options;
  const { tools, callTool } = options.input;

  return {
    apiKey: options.apiKey,
    model: options.model,
    mode: "agent",
    tools: tools.length > 0 ? ["mcp"] : [],
    local: {
      cwd: join(options.directory, "workspace"),
      store: guard.watchStore(new sdk.JsonlLocalAgentStore(join(options.directory, "store"))),
      settingSources: [],
      loadParentRules: false,
      fs: sdk.emptyFs(),
      onToolApproval: async () => ({
        kind: "rejected",
        reason: "Only the app's own tools are available.",
      }),
      customTools: Object.fromEntries(
        tools.map((tool): [string, SDKCustomTool] => [
          tool.name,
          {
            description: tool.description,
            inputSchema: toJsonObject(tool.inputSchema),
            execute: async (args) => {
              guard.signal.throwIfAborted();
              return limitToolResult(await callTool(tool.name, args));
            },
          },
        ]),
      ),
    },
  };
}

export function createGrokRunner(options: {
  loadSdk: () => Promise<GrokSdk>;
  getApiKey: () => Promise<string>;
  model: string;
}): RunAgent {
  return async (input) => {
    const apiKey = await options.getApiKey();
    const sdk = await options.loadSdk();

    try {
      return await withTurnDirectory(sdk, async (directory) => {
        const guard = new ToolGuard(new Set(input.tools.map(({ name }) => name)));
        const model = selectModel(await sdk.models.list({ apiKey }), options.model);
        const agent = await sdk.Agent.create(
          createAgentOptions(sdk, { apiKey, model, directory, input, guard }),
        );

        let result: RunResult;
        try {
          const run = await agent.send(input.prompt, {
            signal: AbortSignal.any([input.signal, guard.signal]),
            ...(input.outputSchema ? { outputSchema: toJsonObject(input.outputSchema) } : {}),
            onDelta: ({ update }) => {
              guard.checkUpdate(update);
              if (update.type === "text-delta") {
                input.onText(update.text);
              } else if (update.type === "thinking-delta") {
                input.onReasoning(update.text);
              }
            },
          });
          result = await run.wait();
        } finally {
          await agent[Symbol.asyncDispose]();
          // Replaces the error of a run that the guard aborted.
          guard.signal.throwIfAborted();
        }

        if (result.status !== "finished") {
          throw new Error(`Grok could not finish: ${result.error?.message ?? result.status}`);
        }
        guard.assertAllChecked();

        const { usage } = result;
        return {
          text: result.result ?? "",
          structuredOutput: result.structuredOutput,
          ...(usage
            ? {
                usage: {
                  promptTokens: usage.inputTokens,
                  completionTokens: usage.outputTokens,
                  totalTokens: usage.inputTokens + usage.outputTokens,
                },
              }
            : {}),
        };
      });
    } catch (error) {
      if (error instanceof sdk.AuthenticationError) {
        throw new AiSignInRequiredError(`Grok rejected the sign-in. ${SIGN_IN_HINT}`, {
          cause: error,
        });
      }
      throw error;
    }
  };
}
