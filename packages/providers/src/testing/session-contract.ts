import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import type { AgentSession, AgentTool, AiProvider, SessionEvent } from "../types.ts";
import { MemoryToolCallStore } from "../tool-calls.ts";

/** What the model does next. A turn ends after the last step. */
export type ModelStep =
  | { type: "text"; text: string }
  | { type: "call"; id: string; name: string; args: Record<string, unknown> }
  /** A tool that the app did not give. */
  | { type: "foreign-call" }
  /** Starts to answer and never finishes. */
  | { type: "hang" };

/** A vendor's real SDK, connected to a scripted model. */
export type FakeVendor = {
  createProvider: (dataDirectory: string) => AiProvider;
  /** Sets what the model does in the next turn. */
  script: (...steps: ModelStep[]) => void;
  /** Has the model answer `generate()` with this. */
  scriptAnswer: (answer: Record<string, unknown>) => void;
  /** Everything the vendor received from us since the last `script()`, as text. */
  received: () => string;
  /** Whether a model call is still open. */
  isConnected: () => boolean;
};

export async function collect(events: AsyncIterable<SessionEvent>): Promise<SessionEvent[]> {
  const collected: SessionEvent[] = [];
  for await (const event of events) {
    collected.push(event);
  }
  return collected;
}

const call = (id: string, name: string, args: Record<string, unknown> = {}): ModelStep => ({
  type: "call",
  id,
  name,
  args,
});
const text = (value: string): ModelStep => ({ type: "text", text: value });

/** What every vendor's sessions must do. */
export function describeSessions(vendor: FakeVendor): void {
  describe("sessions", () => {
    let directory: string;
    let provider: AiProvider;
    let toolCalls: MemoryToolCallStore;
    let session: AgentSession;
    const listRows = vi.fn<AgentTool["execute"]>();
    const createRow = vi.fn<AgentTool["execute"]>();

    const open = (id?: string) =>
      provider.openSession({
        systemPrompt: "You are a test.",
        toolCalls,
        tools: [
          {
            name: "list_rows",
            description: "Lists rows",
            inputSchema: z.object({ limit: z.number().default(10) }),
            needsApproval: false,
            execute: listRows,
          },
          {
            name: "create_row",
            description: "Creates a row",
            inputSchema: z.object({ name: z.string() }),
            needsApproval: true,
            execute: createRow,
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
      await session.stop();
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    });

    /** Runs a turn, and `react` for every event. */
    async function runTurn(
      react: (event: SessionEvent) => Promise<void> | void = () => {},
      message = "Go on",
    ) {
      const events: SessionEvent[] = [];
      for await (const event of session.send({ text: message })) {
        events.push(event);
        await react(event);
      }
      return events;
    }

    const answerWith = (approved: boolean) => async (event: SessionEvent) => {
      if (event.type === "tool-call" && event.needsApproval) {
        expect(createRow).not.toHaveBeenCalled();
        await session.decide(event.id, approved);
      }
    };

    it("streams an answer, and runs a tool that needs no approval right away", async () => {
      vendor.script(call("call-1", "list_rows"), text("You need milk."));

      const events = await runTurn();

      expect(events).toStrictEqual([
        {
          type: "tool-call",
          id: "call-1",
          name: "list_rows",
          input: { limit: 10 },
          needsApproval: false,
        },
        { type: "tool-running", id: "call-1" },
        { type: "tool-finished", id: "call-1", outcome: "finished", result: '["Milk"]' },
        { type: "text", delta: "You need milk." },
        { type: "done", stopped: false },
      ]);
      expect(listRows).toHaveBeenCalledExactlyOnceWith({ limit: 10 }, expect.anything());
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
      expect(createRow).toHaveBeenCalledExactlyOnceWith({ name: "Eggs" }, expect.anything());
    });

    it("does not run a tool that the user declined, and goes on", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Fine."));

      const events = await runTurn(answerWith(false));

      expect(events).toContainEqual({ type: "tool-finished", id: "call-1", outcome: "denied" });
      expect(events.at(-1)).toStrictEqual({ type: "done", stopped: false });
      expect(createRow).not.toHaveBeenCalled();
      expect(vendor.received()).toContain("declined");
    });

    it("refuses an approval for another call, a second approval and a late one", async () => {
      vendor.script(call("call-1", "create_row", { name: "Eggs" }), text("Done."));
      const refused = { status: "rejected", reason: { code: "approval-refused" } };
      const answers: Array<PromiseSettledResult<void>> = [];
      const decide = async (id: string) => {
        answers.push(...(await Promise.allSettled([session.decide(id, true)])));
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
      vendor.script({ type: "foreign-call" }, call("call-1", "list_rows"), text("Done."));

      const events = await runTurn();

      expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "containment" } });
      expect(listRows).not.toHaveBeenCalled();
    });

    it("stops an answer, and can go on after that", async () => {
      vendor.script({ type: "hang" });

      const events = await runTurn((event) => {
        if (event.type === "text") {
          void session.stop();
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
          void session.stop();
        }
      });

      expect(events.slice(1)).toStrictEqual([
        { type: "tool-finished", id: "call-1", outcome: "cancelled" },
        { type: "done", stopped: true },
      ]);
      await expect(session.decide("call-1", true)).rejects.toMatchObject({
        code: "approval-refused",
      });
      expect(createRow).not.toHaveBeenCalled();
    });

    it("waits for a running tool when the turn stops", async () => {
      vendor.script(call("call-1", "list_rows"), text("Done."));
      let finished = false;
      listRows.mockImplementationOnce(async () => {
        await setTimeout(200);
        finished = true;
      });

      let finishedAtStop = false;
      const events = await runTurn(async (event) => {
        if (event.type === "tool-running") {
          await session.stop();
          finishedAtStop = finished;
        }
      });

      expect(finishedAtStop).toBe(true);
      expect(events.slice(2)).toStrictEqual([
        { type: "tool-finished", id: "call-1", outcome: "finished", result: "null" },
        { type: "done", stopped: true },
      ]);
    });

    it("continues a saved session", async () => {
      vendor.script(call("call-1", "list_rows"), text("You need milk."));
      await runTurn();

      session = open(session.id);
      vendor.script(text("Still milk."));

      expect((await runTurn()).at(-1)).toStrictEqual({ type: "done", stopped: false });
    });

    // Claude's SDK has no summary for some of these, and then says that the session does not exist.
    it.each(["<div>hello</div> fix this html", "[Request interrupted by user]", "/clear", "@x"])(
      "continues and deletes a session that starts with %s",
      async (message) => {
        vendor.script(text("Sure."));
        await runTurn(undefined, message);
        expect(session.isSaved).toBe(true);

        session = open(session.id);
        vendor.script(text("Still here."));
        expect((await runTurn()).at(-1)).toStrictEqual({ type: "done", stopped: false });

        await provider.deleteSession(session.id);
        // Also when there is nothing left to delete.
        await provider.deleteSession(session.id);
        expect(await runTurn()).toMatchObject([{ type: "error", error: { code: "session-lost" } }]);
      },
    );

    it("says so when a saved session is gone", async () => {
      session = open("3f0c8a52-6a55-4d4e-9d5c-0d1f6a4f2b11");
      vendor.script(text("Hi."));

      expect(await runTurn()).toMatchObject([{ type: "error", error: { code: "session-lost" } }]);
    });

    it("does not start over when its conversation was deleted after a stopped first turn", async () => {
      vendor.script({ type: "hang" });
      expect(session.isSaved).toBe(false);
      await runTurn((event) => {
        if (event.type === "text") {
          void session.stop();
        }
      });
      expect(session.isSaved).toBe(true);
      await provider.deleteSession(session.id);
      vendor.script(text("Hi."));

      expect(await runTurn()).toMatchObject([{ type: "error", error: { code: "session-lost" } }]);
    });

    it("answers in the shape of a schema", async () => {
      vendor.scriptAnswer({ label: "bill" });

      const answer = await provider.generate({
        systemPrompt: "Label the mail.",
        prompt: "Your invoice",
        schema: z.toJSONSchema(z.object({ label: z.string() })),
      });

      expect(answer).toStrictEqual({ label: "bill" });
    });
  });
}
