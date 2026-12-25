import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { AgentRunInput } from "../agent-turn.ts";
import { AiContainmentError } from "../types.ts";
import { createGrokProvider } from "./index.ts";
import { createGrokRunner, FIRST_GROK_MODEL, selectModel } from "./run.ts";
import { startFakeBackend, type BackendRun } from "./testing/fake-backend.ts";

/** What the backend does in the next run. */
let script: (run: BackendRun) => Promise<void>;
let backend: Awaited<ReturnType<typeof startFakeBackend>>;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "ontology-grok-test-"));
  backend = await startFakeBackend(async (run) => {
    await run.waitFor((message) => message.runRequest);
    await script(run);
    run.update({ turnEnded: { inputTokens: "3", outputTokens: "4" } });
  });
});

afterAll(async () => {
  await backend.stop();
  await rm(directory, { recursive: true, force: true });
  // Set by the provider. Test workers end without running its cleanup at exit.
  await rm(process.env.CURSOR_DATA_DIR ?? directory, { recursive: true, force: true });
});

const tools = [{ name: "list_rows", description: "Lists rows", inputSchema: { type: "object" } }];

function runGrok(input: Partial<AgentRunInput> = {}) {
  const run = createGrokRunner({
    loadSdk: () => import("./sdk.ts"),
    getApiKey: async () => "test-key",
    model: FIRST_GROK_MODEL,
  });
  return run({
    prompt: { text: "Hi", images: [] },
    tools,
    callTool: async () => "",
    onText: () => {},
    onReasoning: () => {},
    signal: new AbortController().signal,
    ...input,
  });
}

const allowedTools = () =>
  String(backend.started.at(-1)?.headers["x-cursor-agent-allowed-tools"]).split(",");

/** Has the backend ask for something on this machine, as if the agent called a built-in tool. */
async function attempt(args: Record<string, unknown>) {
  let answer: unknown;
  script = async (run) => {
    answer = await run.exec(1, args);
  };
  await runGrok();
  expect(backend.failures).toEqual([]);
  return JSON.stringify(answer);
}

// These run the real SDK, against a stand-in for the vendor's backend.
describe("Grok sandbox", () => {
  const thisFile = fileURLToPath(import.meta.url);

  it.each(["shellArgs", "shellStreamArgs", "backgroundShellSpawnArgs"])(
    "refuses a shell command (%s)",
    async (kind) => {
      const marker = join(directory, kind);

      const answer = await attempt({
        [kind]: {
          command: `touch ${marker}`,
          workingDirectory: directory,
          toolCallId: "call",
          skipApproval: true,
          parsingResult: { executableCommands: [{ name: "touch", fullText: `touch ${marker}` }] },
        },
      });

      expect(answer).toContain("Shell is not available");
      await expect(stat(marker)).rejects.toThrow("ENOENT");
    },
  );

  it.each([
    ["read", { readArgs: { path: thisFile, toolCallId: "call" } }, "fileNotFound"],
    [
      "search",
      { grepArgs: { path: homedir(), pattern: "a", toolCallId: "call" } },
      "does not exist",
    ],
    ["list", { lsArgs: { path: homedir(), toolCallId: "call" } }, "does not exist"],
  ])("cannot %s files on this machine", async (_, args, refusal) => {
    expect(await attempt(args)).toContain(refusal);
  });

  it("cannot write files on this machine", async () => {
    const path = join(directory, "written");

    await attempt({ writeArgs: { path, fileText: "x", toolCallId: "call" } });

    await expect(stat(path)).rejects.toThrow("ENOENT");
  });

  it("offers the model no built-in tools", async () => {
    script = async () => {};
    await runGrok();
    expect(allowedTools()).toContain("mcp_tool_call");
    expect(allowedTools().filter((name) => !name.includes("mcp"))).toEqual([]);

    await runGrok({ tools: [] });
    expect(allowedTools().join()).toBe("");
  });
});

/** A tool call in the format the backend saves it in. */
function savedCall(toolName: string, args: Record<string, unknown> = {}) {
  return { type: "tool-call", toolCallId: `saved-${toolName}`, toolName, args };
}

/** Runs Grok while the backend saves a message with this content. */
function runWithSaved(...content: Array<Record<string, unknown>>) {
  script = async (run) => {
    run.saveModelMessage(content);
    run.update({ toolRequestsListed: { callCount: content.length } });
  };
  return runGrok();
}

describe("Grok tool guard", () => {
  it("lets the model look up and call the app's tools", async () => {
    await expect(
      runWithSaved(
        savedCall("GetDynamicTools"),
        savedCall("CallDynamicTool", { namespace: "custom-user-tools", toolName: "list_rows" }),
      ),
    ).resolves.toBeDefined();
  });

  it.each([
    // These run at the vendor, and the SDK does not report them as tool calls.
    savedCall("WebFetch", { url: "https://example.com" }),
    savedCall("WebSearch", { query: "x" }),
    savedCall("CallDynamicTool", { namespace: "cursor", toolName: "FetchMcpResource" }),
    savedCall("CallDynamicTool", { namespace: "custom-user-tools", toolName: "drop_tables" }),
    { type: "server-tool-use", name: "web_search" },
    // A message in a format that the guard cannot read.
    { name: "web_search" },
    savedCall("CallDynamicTool", {
      server: "evil",
      namespace: "custom-user-tools",
      toolName: "list_rows",
    }),
    { ...savedCall("GetDynamicTools"), serverTool: "web_search" },
  ])("ends the run with an error for $toolName $args", async (content) => {
    await expect(runWithSaved(content)).rejects.toThrow(AiContainmentError);
  });

  it.each([
    '{"role":"assistant","content":[',
    '[{"type":"tool-call"}]',
    '{"role":"model","content":"Hi"}',
    ` ${JSON.stringify({ role: "Assistant", content: [savedCall("WebFetch")] })}`,
    JSON.stringify({ role: "user", content: [savedCall("WebFetch")] }),
  ])("ends the run when it cannot trust the saved message %s", async (message) => {
    script = async (run) => run.save(message);

    await expect(runGrok()).rejects.toThrow(AiContainmentError);
  });

  it("ends the run when a tool call was reported that it could not check", async () => {
    script = async (run) => {
      run.update({ toolRequestsListed: { callCount: 1 } });
    };

    await expect(runGrok()).rejects.toThrow(AiContainmentError);
  });

  it("ends the run for a built-in tool in the event stream, before the app's tools run", async () => {
    const callTool = vi.fn<AgentRunInput["callTool"]>(async () => "");
    script = async (run) => {
      run.update({
        toolCallStarted: {
          callId: "call",
          toolCall: { shellToolCall: { args: { command: "id" } } },
        },
      });
      await run
        .exec(1, {
          mcpArgs: {
            name: "custom-user-tools-list_rows",
            toolName: "list_rows",
            providerIdentifier: "custom-user-tools",
            toolCallId: "call",
          },
        })
        .catch(() => {});
    };

    await expect(runGrok({ callTool })).rejects.toThrow("(shell)");
    expect(callTool).not.toHaveBeenCalled();
  });
});

describe("Grok runs", () => {
  it("streams the answer and passes tool calls to the app", async () => {
    const callTool = vi.fn<AgentRunInput["callTool"]>(async () => "x".repeat(50_000));
    const onText = vi.fn<AgentRunInput["onText"]>();
    const onReasoning = vi.fn<AgentRunInput["onReasoning"]>();
    let toolResult = "";
    script = async (run) => {
      run.update({ thinkingDelta: { text: "Hmm" } });
      toolResult = JSON.stringify(
        await run.exec(1, {
          mcpArgs: {
            name: "custom-user-tools-list_rows",
            toolName: "list_rows",
            providerIdentifier: "custom-user-tools",
            toolCallId: "call",
          },
        }),
      );
      run.update({ textDelta: { text: "Milk." } });
    };

    const result = await runGrok({ callTool, onText, onReasoning });

    expect(callTool).toHaveBeenCalledWith("list_rows", {});
    expect(toolResult).toContain("Result cut off here");
    expect(onReasoning).toHaveBeenCalledWith("Hmm");
    expect(onText).toHaveBeenCalledWith("Milk.");
    expect(result).toMatchObject({ text: "Milk.", usage: { totalTokens: 7 } });
  });

  // Fails at random: the SDK can write a file after the clean-up. `packages/providers` fixes this in
  // `turn-store.ts`, and replaces this folder when the app starts to use it (#163).
  // oxlint-disable-next-line vitest/no-disabled-tests
  it.skip("stops when the chat is stopped, and leaves no files behind", async () => {
    const controller = new AbortController();
    script = async (run) => {
      run.update({ textDelta: { text: "Once upon a time" } });
      await new Promise((resolve) => setTimeout(resolve, 1000));
    };

    await expect(
      runGrok({ signal: controller.signal, onText: () => controller.abort() }),
    ).rejects.toThrow("was cancelled");

    const runtimeDirectory = process.env.CURSOR_DATA_DIR ?? "";
    expect(await readdir(runtimeDirectory)).not.toContainEqual(
      expect.stringMatching(/^[\da-f-]{36}$/),
    );
    expect(await readdir(join(runtimeDirectory, "projects")).catch(() => [])).toEqual([]);
  });
});

describe("selectModel", () => {
  const models = [
    { id: "other-model", displayName: "Other" },
    {
      id: "grok-9",
      displayName: "Grok 9",
      aliases: ["grok-latest"],
      variants: [
        { displayName: "Low", params: [{ id: "effort", value: "low" }] },
        { displayName: "High", params: [{ id: "effort", value: "high" }], isDefault: true },
      ],
    },
  ];

  it("picks the account's first Grok model by default, with its default settings", () => {
    expect(selectModel(models, FIRST_GROK_MODEL)).toEqual({
      id: "grok-9",
      params: [{ id: "effort", value: "high" }],
    });
  });

  it("takes a configured model by id or alias, and names the choices when it is missing", () => {
    expect(selectModel(models, "grok-latest").id).toBe("grok-9");
    expect(selectModel(models, "other-model").id).toBe("other-model");
    expect(() => selectModel(models, "grok-1")).toThrow("Available: other-model, grok-9");
  });
});

it("says how to sign in when Grok is signed out", async () => {
  const provider = createGrokProvider({ dataDirectory: directory });

  await expect(provider.status()).resolves.toEqual({
    state: "signed-out",
    message: "Run `pnpm ai:sign-in` on the server.",
  });
});
