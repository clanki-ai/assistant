import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import type { AiError } from "../errors.ts";
import type { AgentSession, AiProvider, SessionEvent, UserMessage } from "../types.ts";
import { MemoryToolCallStore } from "../memory-tool-call-store.ts";
import { type PromiseTool, toExecute } from "./promise-tool.ts";

export type ModelStep =
  | { type: "text"; text: string }
  | { type: "call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "web-search"; id: string; query: string }
  | { type: "foreign-call" }
  /** The vendor replaces the conversation so far with this summary. Not as the first step. */
  | { type: "compaction"; summary: string }
  | { type: "hang" };

export type FakeVendor = {
  createProvider: (dataDirectory: string) => AiProvider;
  /** Deletes the vendor's own copy, as its program can do too. */
  loseSession: (dataDirectory: string, id: string) => Promise<void>;
  script: (...steps: ModelStep[]) => void;
  scriptAnswer: (answer: Record<string, unknown>, ...before: ModelStep[]) => void;
  received: () => string;
  isConnected: () => boolean;
};

type Reaction = (event: SessionEvent) => Promise<void> | void;

export function collect(session: AgentSession, message: UserMessage, react: Reaction = () => {}) {
  const collected: Array<SessionEvent | { type: "error"; error: AiError }> = [];
  return Effect.runPromise(
    session.send(message).pipe(
      Effect.flatMap(
        Stream.runForEach((event) => {
          collected.push(event);
          return Effect.promise(async () => react(event));
        }),
      ),
      Effect.catch((error) =>
        Effect.sync(() => {
          collected.push({ type: "error", error });
        }),
      ),
      Effect.scoped,
      Effect.as(collected),
    ),
  );
}

export const inFastTime = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.raceFirst(
    effect,
    Effect.forever(
      Effect.andThen(TestClock.withLive(Effect.sleep("5 millis")), TestClock.adjust("1 second")),
    ),
  );

const call = (id: string, name: string, args: Record<string, unknown> = {}): ModelStep => ({
  type: "call",
  id,
  name,
  args,
});
const text = (value: string): ModelStep => ({ type: "text", text: value });

export function describeSessions(vendor: FakeVendor): void {
  describe("sessions", () => {
    let directory: string;
    let provider: AiProvider;
    let toolCalls: MemoryToolCallStore;
    let session: AgentSession;
    const listRows = vi.fn<PromiseTool>();
    const createRow = vi.fn<PromiseTool>();

    const open = (id?: string, options: { webSearch?: boolean } = {}) =>
      provider.openSession({
        ...options,
        systemPrompt: "You are a test.",
        toolCalls,
        tools: [
          {
            name: "query_rows",
            description: "Reads rows",
            inputSchema: z.object({ limit: z.number().default(10) }),
            needsApproval: false,
            execute: toExecute(listRows),
          },
          {
            name: "create_row",
            description: "Creates a row",
            inputSchema: z.object({ name: z.string() }),
            needsApproval: true,
            execute: toExecute(createRow),
          },
        ],
        ...(id ? { id, mustExist: true } : {}),
      });

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "clanki-session-test-"));
      provider = vendor.createProvider(directory);
      toolCalls = new MemoryToolCallStore();
      listRows.mockReset().mockResolvedValue(["Milk"]);
      createRow.mockReset().mockResolvedValue({ created: true });
      session = open();
    });

    afterEach(async () => {
      await Effect.runPromise(session.stop);
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    });

    const runTurn = (react?: Reaction, message = "Go on") =>
      collect(session, { text: message }, react);
    const decideCall = (id: string, approved: boolean) =>
      Effect.runPromise(session.decide(id, approved));
    const stop = () => Effect.runPromise(session.stop);

    const answerWith = (approved: boolean) => async (event: SessionEvent) => {
      if (event.type === "tool-call" && event.needsApproval) {
        expect(createRow).not.toHaveBeenCalled();
        await decideCall(event.id, approved);
      }
    };

    it("streams an answer, and runs a tool that needs no approval right away", async () => {
      vendor.script(call("call-1", "query_rows"), text("You need milk."));

      const events = await runTurn();

      expect(events).toStrictEqual([
        {
          type: "tool-call",
          id: "call-1",
          name: "query_rows",
          input: { limit: 10 },
          needsApproval: false,
        },
        { type: "tool-running", id: "call-1" },
        { type: "tool-finished", id: "call-1", outcome: "finished" },
        { type: "text", delta: "You need milk." },
        { type: "done", stopped: false },
      ]);
      expect(listRows).toHaveBeenCalledExactlyOnceWith(
        { limit: 10 },
        expect.any(AbortSignal),
        "call-1",
      );
      expect(vendor.received()).toContain("Milk");
    });

    it("runs a tool that needs approval only after the user approved it", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Done."));

      const events = await runTurn(answerWith(true));

      expect(events.map(({ type }) => type)).toStrictEqual([
        "tool-call",
        "tool-running",
        "tool-finished",
        "text",
        "done",
      ]);
      expect(createRow).toHaveBeenCalledExactlyOnceWith(
        { name: "Eggs" },
        expect.any(AbortSignal),
        "call-1",
      );
    });

    it("does not run a tool that the user declined, and goes on", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Fine."));

      const events = await runTurn(answerWith(false));

      expect(events).toContainEqual({ type: "tool-finished", id: "call-1", outcome: "denied" });
      expect(events.at(-1)).toStrictEqual({ type: "done", stopped: false });
      expect(createRow).not.toHaveBeenCalled();
      expect(vendor.received()).toContain("The user said no to this call");
    });

    it("refuses an approval for another call, a second approval and a late one", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Done."));
      const refused = { status: "rejected", reason: { code: "approval-refused" } };
      const answers: Array<PromiseSettledResult<void>> = [];
      const decide = async (id: string) => {
        answers.push(...(await Promise.allSettled([decideCall(id, true)])));
      };

      await runTurn(async (event) => {
        if (event.type === "tool-call") {
          await decide("call-2");
          await decide("call-1");
          await decide("call-1");
        }
      });
      await decide("call-1");

      expect(answers).toMatchObject([refused, { status: "fulfilled" }, refused, refused]);
      expect(createRow).toHaveBeenCalledOnce();
    });

    it("does not let the model reuse an approved call, with the same or other input", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Done."));
      await runTurn(answerWith(true));

      for (const name of ["Eggs", "Bacon"]) {
        vendor.script(call("call-1", "create_row", { name }), text("Again."));
        const events = await runTurn(answerWith(true));
        expect(events.filter(({ type }) => type === "tool-running")).toStrictEqual([]);
      }

      expect(createRow).toHaveBeenCalledOnce();
    });

    it("ends the turn with an error when the model uses a tool that is not ours", async () => {
      vendor.script({ type: "foreign-call" }, call("call-1", "query_rows"), text("Done."));

      const events = await runTurn();

      expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "containment" } });
      expect(listRows).not.toHaveBeenCalled();
    });

    it("records and reports a web search that the vendor runs", async () => {
      session = open(undefined, { webSearch: true });
      vendor.script(
        { type: "web-search", id: "search-1", query: "weather in Utrecht" },
        text("Sunny."),
      );

      expect(await runTurn()).toStrictEqual([
        {
          type: "tool-call",
          id: "search-1",
          name: "web_search",
          input: { query: "weather in Utrecht" },
          needsApproval: false,
        },
        { type: "tool-finished", id: "search-1", outcome: "finished" },
        { type: "text", delta: "Sunny." },
        { type: "done", stopped: false },
      ]);
      expect([...toolCalls.calls.values()]).toMatchObject([
        { name: "web_search", input: { query: "weather in Utrecht" }, state: "finished" },
      ]);
    });

    it("ends the turn with an error for a web search in a session without it", async () => {
      vendor.script({ type: "web-search", id: "search-1", query: "x" }, text("Done."));

      expect((await runTurn()).at(-1)).toMatchObject({
        type: "error",
        error: { code: "containment" },
      });
    });

    it("stops an answer, and can go on after that", async () => {
      vendor.script({ type: "hang" });

      const events = await runTurn((event) => {
        if (event.type === "text") {
          void stop();
        }
      });

      expect(events.at(-1)).toStrictEqual({ type: "done", stopped: true });
      await vi.waitFor(() => expect(vendor.isConnected()).toBe(false));
      vendor.script(text("Hello again."));
      expect(await runTurn()).toStrictEqual([
        { type: "text", delta: "Hello again." },
        { type: "done", stopped: false },
      ]);
    });

    it("cancels a call that waits for approval when the turn stops", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Done."));

      const events = await runTurn((event) => {
        if (event.type === "tool-call") {
          void stop();
        }
      });

      expect(events.slice(1)).toStrictEqual([
        { type: "tool-finished", id: "call-1", outcome: "cancelled" },
        { type: "done", stopped: true },
      ]);
      await expect(decideCall("call-1", true)).rejects.toMatchObject({
        code: "approval-refused",
      });
      expect(createRow).not.toHaveBeenCalled();
    });

    it("waits for a running tool when the turn stops", async () => {
      vendor.script(call("call-1", "query_rows"), text("Done."));
      let finished = false;
      listRows.mockImplementationOnce(async () => {
        await setTimeout(200);
        finished = true;
      });

      let finishedAtStop = false;
      const events = await runTurn(async (event) => {
        if (event.type === "tool-running") {
          await stop();
          finishedAtStop = finished;
        }
      });

      expect(finishedAtStop).toBe(true);
      expect(events.slice(2)).toStrictEqual([
        { type: "tool-finished", id: "call-1", outcome: "finished" },
        { type: "done", stopped: true },
      ]);
    });

    it("goes on after the vendor compacted the conversation, in the same turn and the next", async () => {
      vendor.script(
        call("call-1", "create_row", { name: "Eggs" }),
        { type: "compaction", summary: "SUMMARY" },
        text("Done."),
      );
      const events = await runTurn(answerWith(true));
      expect(events.slice(2).filter(({ type }) => type !== "forgot")).toStrictEqual([
        { type: "tool-finished", id: "call-1", outcome: "finished" },
        { type: "text", delta: "Done." },
        { type: "done", stopped: false },
      ]);

      createRow.mockClear();
      session = open(session.id);
      vendor.script(call("call-2", "create_row", { name: "Bacon" }), text("Done."));
      expect((await runTurn(answerWith(true))).at(-1)).toStrictEqual({
        type: "done",
        stopped: false,
      });
      expect(createRow).toHaveBeenCalledExactlyOnceWith(
        { name: "Bacon" },
        expect.any(AbortSignal),
        "call-2",
      );
    });

    // Claude's SDK has no summary for some of these, and then says that the session does not exist.
    it.each(["<div>hello</div> fix this html", "[Request interrupted by user]", "/clear", "@x"])(
      "continues a session that starts with %s",
      async (message) => {
        vendor.script(text("Sure."));
        await runTurn(undefined, message);
        expect(session.isSaved).toBe(true);

        session = open(session.id);
        vendor.script(text("Still here."));
        expect((await runTurn()).at(-1)).toStrictEqual({ type: "done", stopped: false });

        await vendor.loseSession(directory, session.id);
        expect(await runTurn()).toMatchObject([{ type: "error", error: { code: "session-lost" } }]);
      },
    );

    it("does not start over when its conversation is gone after a stopped first turn", async () => {
      vendor.script({ type: "hang" });
      expect(session.isSaved).toBe(false);
      await runTurn((event) => {
        if (event.type === "text") {
          void stop();
        }
      });
      expect(session.isSaved).toBe(true);
      await vendor.loseSession(directory, session.id);
      vendor.script(text("Hi."));

      expect(await runTurn()).toMatchObject([{ type: "error", error: { code: "session-lost" } }]);
    });

    it("answers in the shape of a schema", async () => {
      vendor.scriptAnswer({ label: "bill" });

      const answer = await Effect.runPromise(
        provider.generate({
          systemPrompt: "Label the mail.",
          prompt: "Your invoice",
          schema: z.toJSONSchema(z.object({ label: z.string() })),
        }),
      );

      expect(answer).toStrictEqual({ label: "bill" });
    });

    const generateWithRows = () =>
      Effect.runPromise(
        provider.generate({
          systemPrompt: "Label the mail.",
          prompt: "Your invoice",
          schema: z.toJSONSchema(z.object({ label: z.string() })),
          tools: [
            {
              name: "query_rows",
              description: "Reads rows",
              inputSchema: z.object({ limit: z.number().default(10) }),
              needsApproval: false,
              execute: toExecute(listRows),
            },
          ],
        }),
      );

    it("looks something up before it answers in the shape of a schema", async () => {
      vendor.scriptAnswer({ label: "bill" }, call("call-1", "query_rows"));

      expect(await generateWithRows()).toStrictEqual({ label: "bill" });

      expect(listRows).toHaveBeenCalledExactlyOnceWith(
        { limit: 10 },
        expect.any(AbortSignal),
        "call-1",
      );
      expect(vendor.received()).toContain("Milk");
    });

    it("gives no answer in a shape when the model uses a tool that is not ours", async () => {
      vendor.scriptAnswer({ label: "bill" }, { type: "foreign-call" });

      await expect(generateWithRows()).rejects.toMatchObject({ code: "containment" });
    });
  });
}
