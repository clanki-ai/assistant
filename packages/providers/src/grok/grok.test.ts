import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import { afterAll, beforeAll, describe, vi } from "vite-plus/test";
import { z } from "zod";

import {
  collect,
  describeSessions,
  inFastTime,
  type ModelStep,
} from "../testing/session-contract.ts";
import { MemoryToolCallStore } from "../tool-calls.ts";
import type { AgentTool, SessionOptions } from "../types.ts";
import { createGrokProvider, selectModel } from "./index.ts";
import { type BackendRun, startFakeBackend } from "./testing/fake-backend.ts";

/** What the backend does in the next run. */
let script: (run: BackendRun) => Promise<void>;
let backend: Awaited<ReturnType<typeof startFakeBackend>>;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "clanki-grok-test-"));
  backend = await startFakeBackend(async (run) => {
    await run.waitFor((message) => message.runRequest);
    await script(run);
    run.update({ turnEnded: { inputTokens: "3", outputTokens: "4" } });
  });
  const { FileCredentialStore } = await import("./sdk.ts");
  await new FileCredentialStore(join(directory, "sign-in", "auth.json")).save({
    version: 1,
    apiKey: "test-key",
    backendUrl: process.env.CURSOR_BACKEND_URL ?? "",
    createdAtMs: Date.UTC(2026, 0, 1),
  });
});

afterAll(async () => {
  await backend.stop();
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  // Set by the provider. Test workers end without running its cleanup at exit.
  await rm(process.env.CURSOR_DATA_DIR ?? directory, { recursive: true, force: true });
});

const createProvider = (dataDirectory = directory) =>
  createGrokProvider({ dataDirectory, signInDirectory: join(directory, "sign-in") });

/** A call of one of our tools, as the backend passes it to the SDK. */
function appCall(toolName: string, toolCallId = "call", args: Record<string, unknown> = {}) {
  return {
    mcpArgs: {
      name: `custom-user-tools-${toolName}`,
      toolName,
      providerIdentifier: "custom-user-tools",
      toolCallId,
      args,
    },
  };
}

const foreignCall = {
  toolCallStarted: {
    callId: "foreign",
    toolCall: { shellToolCall: { args: { command: "id" } } },
  },
};

async function play(run: BackendRun, steps: ModelStep[]) {
  for (const [index, step] of steps.entries()) {
    if (step.type === "text") {
      run.update({ textDelta: { text: step.text } });
    } else if (step.type === "call") {
      await run.exec(index + 1, appCall(step.name, step.id, step.args));
    } else if (step.type === "foreign-call") {
      run.update(foreignCall);
    } else {
      run.update({ textDelta: { text: "Once upon a time" } });
      await run.closed;
    }
  }
}

// These run the real SDK, against a stand-in for the vendor's backend.
describeSessions({
  createProvider,
  script: (...steps) => {
    script = (run) => play(run, steps);
  },
  scriptAnswer: (answer) => {
    script = (run) => {
      run.update({ textDelta: { text: JSON.stringify(answer) } });
      return Promise.resolve();
    };
  },
  received: () => JSON.stringify(backend.started.at(-1)?.received),
  isConnected: () => backend.isConnected(),
});

const allowedTools = () =>
  String(backend.started.at(-1)?.headers["x-cursor-agent-allowed-tools"]).split(",");
/** Of the SDK to the backend, in the latest run. */
const firstMessage = () => JSON.stringify(backend.started.at(-1)?.received[0]);

const listRows = vi.fn<AgentTool["execute"]>(() => Promise.resolve([]));

function openSession(options: Partial<SessionOptions> = {}) {
  return createProvider().openSession({
    systemPrompt: "You are a test.",
    toolCalls: new MemoryToolCallStore(),
    tools: [
      {
        name: "list_rows",
        description: "Lists rows",
        inputSchema: z.object({}),
        needsApproval: false,
        execute: listRows,
      },
    ],
    ...options,
  });
}

async function runGrok(options?: Partial<SessionOptions>) {
  const events = await collect(openSession(options), { text: "Hi" });
  return events.at(-1);
}

/** Has the backend ask for something on this machine, as if the agent called a built-in tool. */
async function attempt(args: Record<string, unknown>) {
  let answer: unknown;
  script = async (run) => {
    answer = await run.exec(1, args);
  };
  await runGrok();
  return JSON.stringify(answer);
}

describe("Grok sandbox", () => {
  const thisFile = import.meta.filename;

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
    expect(allowedTools().filter((name) => !name.includes("mcp"))).toStrictEqual([]);

    await runGrok({ tools: [] });
    expect(allowedTools().join(",")).toBe("");
  });
});

/** A tool call in the format the backend saves it in. */
function savedCall(toolName: string, args: Record<string, unknown> = {}) {
  return { type: "tool-call", toolCallId: `saved-${toolName}`, toolName, args };
}

/** Runs Grok while the backend saves a message with this content. */
function runWithSaved(...content: Array<Record<string, unknown>>) {
  script = (run) => {
    run.saveModelMessage(content);
    run.update({ toolRequestsListed: { callCount: content.length } });
    return Promise.resolve();
  };
  return runGrok();
}

describe("Grok tool guard", () => {
  const violation = { type: "error", error: { code: "containment" } };

  it("lets the model look up and call the app's tools", async () => {
    await expect(
      runWithSaved(
        savedCall("GetDynamicTools"),
        savedCall("CallDynamicTool", { namespace: "custom-user-tools", toolName: "list_rows" }),
      ),
    ).resolves.toStrictEqual({ type: "done", stopped: false });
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
  ])("ends the turn with an error for $toolName $args", async (content) => {
    expect(await runWithSaved(content)).toMatchObject(violation);
  });

  it.each([
    '{"role":"assistant","content":[',
    '[{"type":"tool-call"}]',
    '{"role":"model","content":"Hi"}',
    ` ${JSON.stringify({ role: "Assistant", content: [savedCall("WebFetch")] })}`,
    JSON.stringify({ role: "user", content: [savedCall("WebFetch")] }),
  ])("ends the turn when it cannot trust the saved message %s", async (message) => {
    script = (run) => {
      run.save(message);
      return Promise.resolve();
    };

    expect(await runGrok()).toMatchObject(violation);
  });

  it("ends the turn when a tool call was reported that it could not check", async () => {
    script = (run) => {
      run.update({ toolRequestsListed: { callCount: 1 } });
      return Promise.resolve();
    };

    expect(await runGrok()).toMatchObject(violation);
  });

  it("does not take a message of an earlier turn for the call that was reported", async () => {
    const session = openSession();
    script = (run) => {
      run.saveModelMessage([savedCall("GetMcpTools")]);
      run.update({ toolRequestsListed: { callCount: 1 } });
      return Promise.resolve();
    };
    await collect(session, { text: "Hi" });

    const events = await collect(session, { text: "And now?" });

    expect(events.at(-1)).toMatchObject(violation);
  });

  it("ends the turn before an app tool runs that comes along with a built-in one", async () => {
    listRows.mockClear();
    script = async (run) => {
      run.update(foreignCall);
      await run.exec(1, appCall("list_rows")).catch(() => {});
    };

    expect(await runGrok()).toMatchObject(violation);
    expect(listRows).not.toHaveBeenCalled();
  });
});

describe("Grok sessions", () => {
  it("gives the instructions once, at the start of the conversation", async () => {
    const session = openSession();
    script = (run) => play(run, [{ type: "call", id: "call-1", name: "list_rows", args: {} }]);
    await collect(session, { text: "What do I need?" });
    expect(firstMessage()).toMatch(/You are a test\..*What do I need\?/);

    await collect(openSession({ id: session.id, mustExist: true }), { text: "Are you sure?" });

    expect(firstMessage()).toContain("Are you sure?");
    expect(firstMessage()).not.toContain("You are a test.");
  });

  it("leaves no files behind when an answer in a shape is stopped", async () => {
    const stop = new AbortController();
    script = async (run) => {
      run.update({ textDelta: { text: "{" } });
      stop.abort();
      await run.closed;
    };

    const answer = Effect.runPromise(
      createProvider().generate({
        systemPrompt: "Label the mail.",
        prompt: "Your invoice",
        schema: { type: "object" },
      }),
      { signal: stop.signal },
    );
    await expect(answer).rejects.toThrow("interrupted");

    // The SDK used to write a last file after its run.
    // oxlint-disable-next-line clanki/no-real-time-wait-in-tests -- gives a write that should not come the time to show
    await setTimeout(300);
    expect(await readdir(join(directory, "grok", "steps"))).toStrictEqual([]);
  });
});

describe.each(["while it starts the agent", "during the answer"])("the SDK hangs %s", (moment) => {
  it.effect("and an answer still stops", () =>
    Effect.gen(function* () {
      const { Agent } = yield* Effect.promise(() => import("./sdk.ts"));
      const never = new Promise<never>(() => {});
      const called = Promise.withResolvers<undefined>();
      const hang = () => {
        called.resolve(undefined);
        return never;
      };
      const create = Agent.create.bind(Agent);
      const spy = vi.spyOn(Agent, "create").mockImplementation(async (options) => {
        if (moment === "while it starts the agent") {
          return hang();
        }
        const agent = await create(options);
        vi.spyOn(agent, "send").mockImplementation(hang);
        vi.spyOn(agent, Symbol.asyncDispose).mockReturnValue(never);
        return agent;
      });
      const session = openSession();
      const events = yield* session.send({ text: "Hi" });
      yield* Effect.promise(() => called.promise);

      yield* inFastTime(session.stop);

      expect(yield* Stream.runCollect(events)).toStrictEqual([{ type: "done", stopped: true }]);
      spy.mockRestore();
    }),
  );
});

it("fails the Grok sign-in, not the server, when the page cannot be shown", async () => {
  const { auth } = await import("./sdk.ts");
  const login = vi.spyOn(auth, "login").mockImplementation(async (options) => {
    options?.onLoginUrl?.("https://example.com/login");
    return new Promise<never>((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new Error("Stopped")));
    });
  });

  await expect(
    Effect.runPromise(
      createProvider().signIn({
        onUrl: () => Promise.reject(new Error("The browser is gone")),
        readCode: () => Promise.resolve(""),
      }),
    ),
  ).rejects.toMatchObject({
    code: "failed",
    cause: { message: "The browser is gone" },
  });
  login.mockRestore();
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

  const select = (requested?: string) => Result.getOrThrow(selectModel(models, requested));

  it("picks the account's first Grok model by default, with its default settings", () => {
    expect(select()).toStrictEqual({
      id: "grok-9",
      params: [{ id: "effort", value: "high" }],
    });
  });

  it("takes a configured model by id or alias, and names the choices when it is missing", () => {
    expect(select("grok-latest").id).toBe("grok-9");
    expect(select("other-model").id).toBe("other-model");
    expect(() => select("grok-1")).toThrow("Available: other-model, grok-9");
  });
});

it("asks for a sign-in when Grok refuses the current one", async () => {
  backend.refuseSignIn(true);
  try {
    await expect(Effect.runPromise(createProvider().models)).rejects.toMatchObject({
      code: "sign-in-required",
    });
  } finally {
    backend.refuseSignIn(false);
  }
});

it("asks for a sign-in when Grok is signed out", async () => {
  const provider = createGrokProvider({
    dataDirectory: directory,
    signInDirectory: join(directory, "nobody"),
  });

  await expect(Effect.runPromise(provider.status)).resolves.toMatchObject({ state: "signed-out" });
  const session = provider.openSession({
    systemPrompt: "",
    tools: [],
    toolCalls: new MemoryToolCallStore(),
  });
  expect(await collect(session, { text: "Hi" })).toMatchObject([
    { type: "error", error: { code: "sign-in-required" } },
  ]);
});
