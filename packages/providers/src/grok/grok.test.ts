import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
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
import { MemoryToolCallStore } from "../testing/memory-tool-call-store.ts";
import type { SessionOptions } from "../types.ts";
import { createGrokProvider, selectModel } from "./index.ts";
import { type BackendRun, startFakeBackend } from "./testing/fake-backend.ts";

let script: (run: BackendRun) => Promise<void>;
let backend: Awaited<ReturnType<typeof startFakeBackend>>;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "clanki-grok-test-"));
  backend = await startFakeBackend(async (run) => {
    await run.waitFor((message) => message.runRequest);
    await script(run);
    if (!run.failure) {
      run.update({ turnEnded: { inputTokens: "3", outputTokens: "4" } });
    }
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
    } else if (step.type === "web-search") {
      run.saveModelMessage([{ ...searchCall({ search_term: step.query }), toolCallId: step.id }]);
      run.update({ toolRequestsListed: { callCount: 1 } });
      await run.waitFor(({ kvClientMessage }) => kvClientMessage);
    } else if (step.type === "compaction") {
      run.compact(step.summary);
    } else if (step.type === "foreign-call") {
      run.update(foreignCall);
    } else {
      run.update({ textDelta: { text: "Once upon a time" } });
      await run.closed;
    }
  }
}

describeSessions({
  createProvider,
  loseSession: (dataDirectory, id) =>
    rm(join(dataDirectory, "grok", "sessions", id), { recursive: true }),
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
const firstMessage = () => JSON.stringify(backend.started.at(-1)?.received[0]);

function openSession(options: Partial<SessionOptions> = {}) {
  return createProvider().openSession({
    systemPrompt: "You are a test.",
    toolCalls: new MemoryToolCallStore(),
    tools: [
      {
        name: "query_rows",
        description: "Reads rows",
        inputSchema: z.object({}),
        needsApproval: false,
        execute: () => Effect.succeed([]),
      },
    ],
    ...options,
  });
}

async function runGrok(options?: Partial<SessionOptions>) {
  const events = await collect(openSession(options), { text: "Hi" });
  return events.at(-1);
}

async function attempt(args: Record<string, unknown>) {
  let answer: unknown;
  script = async (run) => {
    answer = await run.exec(1, args);
  };
  await runGrok();
  return JSON.stringify(answer);
}

describe("Grok sandbox", () => {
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

  it("cannot read files on this machine", async () => {
    const path = join(directory, "private");
    await writeFile(path, "what it says");

    const answer = await attempt({ readArgs: { path, toolCallId: "call" } });

    expect(answer).toContain("fileNotFound");
    expect(answer).not.toContain("what it says");
  });

  it.each([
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

  it("offers the model no built-in tools but web search, in a session that has it", async () => {
    script = async () => {};

    await runGrok();
    expect(allowedTools()).toContain("mcp_tool_call");
    expect(allowedTools().filter((name) => !name.includes("mcp"))).toStrictEqual([]);

    await runGrok({ tools: [] });
    expect(allowedTools().join(",")).toBe("");

    await runGrok({ tools: [], webSearch: true });
    expect(allowedTools()).toStrictEqual(["web_search_tool_call"]);
  });
});

function savedCall(toolName: string, args: Record<string, unknown> = {}) {
  return { type: "tool-call", toolCallId: `saved-${toolName}`, toolName, args };
}

const searchCall = (args: Record<string, unknown>) =>
  savedCall("CallDynamicTool", { namespace: "cursor", toolName: "WebSearch", arguments: args });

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
        savedCall("CallDynamicTool", { namespace: "custom-user-tools", toolName: "query_rows" }),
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
    { name: "web_search" },
    savedCall("CallDynamicTool", {
      server: "evil",
      namespace: "custom-user-tools",
      toolName: "query_rows",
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

  it.each([
    searchCall({ q: "nobody would see this" }),
    savedCall("CallDynamicTool", {
      namespace: "cursor",
      toolName: "WebFetch",
      arguments: { url: "https://example.com", search_term: "x" },
    }),
    savedCall("CallDynamicTool", { namespace: "cursor", toolName: "FetchMcpResource" }),
  ])("ends the turn for $toolName $args in a session with web search", async (content) => {
    script = (run) => {
      run.saveModelMessage([content]);
      return Promise.resolve();
    };

    expect(await runGrok({ webSearch: true })).toMatchObject(violation);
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
});

/** Sends messages in one chat, and tells which instructions Grok gets with each. */
function startChat() {
  const { id } = openSession();
  let calls = 0;
  return async (systemPrompt: string, ...steps: ModelStep[]) => {
    calls += 1;
    // The fake backend has the SDK save the conversation only with a call.
    const call: ModelStep = { type: "call", id: `call-${calls}`, name: "query_rows", args: {} };
    script = (run) => play(run, [call, ...steps]);
    await collect(openSession({ id, systemPrompt }), { text: "What do I need?" });
    expect(firstMessage()).toContain("What do I need?");
    return /You are \w+\./.exec(firstMessage())?.[0];
  };
}

describe("Grok sessions", () => {
  describe("instructions", () => {
    it("are given at the start of the conversation, and again only when they changed", async () => {
      const send = startChat();

      expect(await send("You are old.")).toBe("You are old.");
      expect(await send("You are old.")).toBeUndefined();
      expect(await send("You are new.")).toBe("You are new.");
      expect(await send("You are new.")).toBeUndefined();
    });

    it("are given again after a summary, which can lose them", async () => {
      const compaction: ModelStep = { type: "compaction", summary: "SUMMARY" };
      const send = startChat();

      await send("You are old.", compaction);
      expect(await send("You are old.")).toBe("You are old.");
      expect(await send("You are old.", compaction)).toBeUndefined();
      expect(await send("You are old.")).toBe("You are old.");
      expect(await send("You are old.")).toBeUndefined();
    });
  });

  it("says that the model may have forgotten what it was told after a summary", async () => {
    script = (run) => play(run, [{ type: "compaction", summary: "SUMMARY" }]);

    expect(await collect(openSession(), { text: "Hi" })).toStrictEqual([
      { type: "forgot" },
      { type: "done", stopped: false },
    ]);
  });

  it("goes on with the conversation when another model is chosen", async () => {
    // Saves a conversation of one message.
    script = (run) => play(run, [{ type: "compaction", summary: "SUMMARY" }]);
    const { id } = openSession({ model: "grok-test" });
    await collect(openSession({ id, model: "grok-test" }), { text: "Hi" });

    script = async () => {};
    await collect(openSession({ id, mustExist: true, model: "grok-other" }), { text: "And now?" });

    expect(backend.started.at(-1)?.received[0]).toMatchObject({
      runRequest: {
        conversationState: { rootPromptMessagesJson: [expect.any(String)] },
        requestedModel: { modelId: "grok-other" },
      },
    });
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

it("passes the limit of steps on, and names it when it ends an answer", async () => {
  script = (run) => {
    run.fail("ERROR_RUN_LIMIT_REACHED");
    return Promise.resolve();
  };

  expect(await runGrok({ maxSteps: 2 })).toMatchObject({
    type: "error",
    error: { code: "step-limit-reached" },
  });
  expect(backend.started.at(-1)?.received[0]).toMatchObject({
    runRequest: { runLimits: { maxSteps: 2 } },
  });
});

describe("Grok limits", () => {
  it("come from the vendor's dashboard, with the token for our key", async () => {
    backend.setUsage({
      billingCycleStart: "1767225600000",
      billingCycleEnd: "1769904000000",
      planUsage: { autoPercentUsed: 1.5, apiPercentUsed: 0, totalPercentUsed: 1 },
    });

    const period = { startedAt: new Date(1767225600000), resetsAt: new Date(1769904000000) };
    expect(await Effect.runPromise(createProvider().limits)).toStrictEqual([
      { id: "cursor-models", name: "Cursor Models", usedPercent: 1.5, ...period },
      { id: "other-models", name: "Other Models", usedPercent: 0, ...period },
    ]);
    expect(backend.usageRequests.at(-1)?.authorization).toBe("Bearer a.b.c");
  });

  it("are empty for an account without a plan", async () => {
    backend.setUsage({ billingCycleEnd: "1769904000000" });

    expect(await Effect.runPromise(createProvider().limits)).toStrictEqual([]);
  });

  it("need a new sign-in when the vendor refuses the key", async () => {
    backend.refuseSignIn(true);

    await expect(Effect.runPromise(createProvider().limits)).rejects.toMatchObject({
      code: "sign-in-required",
    });
    backend.refuseSignIn(false);
  });

  it("are named when one ends an answer", async () => {
    script = (run) => {
      run.fail("ERROR_PRO_USER_USAGE_LIMIT");
      return Promise.resolve();
    };

    expect(await runGrok()).toMatchObject({ type: "error", error: { code: "limit-reached" } });
  });
});
