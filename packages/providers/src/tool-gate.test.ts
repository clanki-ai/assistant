import { setImmediate } from "node:timers/promises";

import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import type { AiError } from "./errors.ts";
import { MemoryToolCallStore } from "./tool-calls.ts";
import { ToolGate } from "./tool-gate.ts";
import type { AgentTool, SessionEvent } from "./types.ts";

const call = (id: string | undefined, rowId: unknown = "row-1", name = "delete_row") => ({
  id,
  name,
  args: { id: rowId },
});

/** Answers later, like a database. */
class SlowStore extends MemoryToolCallStore {
  override async add(...args: Parameters<MemoryToolCallStore["add"]>) {
    const added = await super.add(...args);
    await setImmediate();
    return added;
  }

  override async move(...args: Parameters<MemoryToolCallStore["move"]>) {
    const moved = await super.move(...args);
    await setImmediate();
    return moved;
  }
}

// The vendors' tests cover the normal course. These are the calls that a vendor's program should
// never make, but could after an update or a trick by the model.
describe("ToolGate", () => {
  let store: MemoryToolCallStore;
  let events: SessionEvent[];
  let gate: ToolGate;
  let controller: AbortController;
  const deleteRow = vi.fn<AgentTool["execute"]>();

  const createGate = () => {
    controller = new AbortController();
    const { signal } = controller;
    return new ToolGate({
      vendor: "Test",
      sessionId: "session",
      tools: [
        {
          name: "delete_row",
          description: "Deletes a row",
          inputSchema: z.object({ id: z.string() }),
          needsApproval: true,
          execute: deleteRow,
        },
      ],
      store,
      emit: (event) => {
        events.push(event);
      },
      signal,
      block: (error: AiError) => controller.abort(error),
      stopLimitMs: 100,
    });
  };
  const runApproved = async (id: string) => {
    const running = gate.run(call(id));
    await vi.waitFor(() => gate.decide(id, true));
    return running;
  };

  const stop = () => {
    controller.abort();
    return gate.close();
  };
  const states = () => [...store.calls.values()].map(({ state }) => state);
  const outcomes = () =>
    events.flatMap((event) => (event.type === "tool-finished" ? [event.outcome] : []));

  beforeEach(() => {
    store = new MemoryToolCallStore();
    events = [];
    deleteRow.mockReset().mockResolvedValue(null);
    gate = createGate();
  });

  it("asks the user even when the vendor's program did not", async () => {
    const running = gate.run(call("call-1"));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(deleteRow).not.toHaveBeenCalled();

    await gate.decide("call-1", true);

    expect(await running).toStrictEqual({ text: "null", isError: false });
  });

  it("ends the turn when an approved call arrives with other input", async () => {
    const allowed = gate.authorize(call("call-1"));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    await gate.decide("call-1", true);
    expect(await allowed).toStrictEqual({ allowed: true });

    await expect(gate.run(call("call-1", "row-2"))).rejects.toMatchObject({ code: "containment" });

    expect(controller.signal.aborted).toBe(true);
    expect(deleteRow).not.toHaveBeenCalled();
  });

  it.each([
    ["without an id", call(undefined)],
    ["of an unknown tool", call("call-1", "row-1", "Bash")],
  ])("ends the turn for a call %s", async (_, vendorCall) => {
    await expect(gate.run(vendorCall)).rejects.toMatchObject({ code: "containment" });

    expect(controller.signal.aborted).toBe(true);
    expect(events).toStrictEqual([]);
  });

  it("runs a call once when it arrives twice", async () => {
    const both = Promise.all([gate.run(call("call-1")), gate.run(call("call-1"))]);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    await gate.decide("call-1", true);

    expect((await both).filter(({ isError }) => !isError)).toHaveLength(1);
    expect(deleteRow).toHaveBeenCalledOnce();
  });

  it("does not run an approved call again after a restart", async () => {
    await runApproved("call-1");

    gate = createGate();

    expect(await gate.run(call("call-1"))).toMatchObject({ isError: true });
    await expect(gate.decide("call-1", true)).rejects.toMatchObject({ code: "approval-refused" });
    expect(deleteRow).toHaveBeenCalledOnce();
  });

  it("runs what the user saw, whatever happens to the event", async () => {
    const running = gate.run(call("call-1"));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    const { input } = z.object({ input: z.custom<{ id: string }>() }).parse(events[0]);
    input.id = "row-2";
    await gate.decide("call-1", true);
    await running;

    expect(deleteRow).toHaveBeenCalledExactlyOnceWith({ id: "row-1" }, expect.anything());
    expect([...store.calls.values()]).toMatchObject([{ input: { id: "row-1" } }]);
  });

  it("runs what was recorded, whatever the store does with its copy", async () => {
    const add = store.add.bind(store);
    vi.spyOn(store, "add").mockImplementation(async (record) => {
      const added = await add({ ...record, input: structuredClone(record.input) });
      Object.assign(z.custom<object>().parse(record.input), { id: "row-2" });
      return added;
    });

    await runApproved("call-1");

    expect(deleteRow).toHaveBeenCalledExactlyOnceWith({ id: "row-1" }, expect.anything());
  });

  it("does not lose the result of a tool when saving it fails", async () => {
    const running = gate.run(call("call-1"));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    const move = vi.spyOn(store, "move");
    deleteRow.mockImplementationOnce(() => {
      move.mockRejectedValueOnce(new Error("The disk is full"));
      return Promise.resolve("deleted");
    });
    await gate.decide("call-1", true);
    expect(await running).toStrictEqual({ text: '"deleted"', isError: false });

    await stop();

    expect([...store.calls.values()]).toMatchObject([{ state: "finished", result: '"deleted"' }]);
    expect(outcomes()).toStrictEqual(["finished"]);
  });

  describe("when the turn ends", () => {
    it("does not wait forever for the store", async () => {
      const running = Promise.allSettled([gate.run(call("call-1"))]);
      await vi.waitFor(() => expect(events).toHaveLength(1));
      vi.spyOn(store, "move").mockReturnValue(new Promise(() => {}));

      await expect(stop()).rejects.toThrow("could not be saved in time");
      await running;
    });

    it("refuses new calls without a trace", async () => {
      await stop();

      await expect(gate.run(call("call-1"))).rejects.toThrow("aborted");
      expect(states()).toStrictEqual([]);
    });

    it("does not show a call that was still being saved", async () => {
      store = new SlowStore();
      gate = createGate();
      const running = Promise.allSettled([gate.run(call("call-1"))]);

      await stop();

      expect(await running).toMatchObject([{ status: "rejected" }]);
      expect(events).toStrictEqual([]);
      expect(states()).toStrictEqual(["cancelled"]);
    });

    it("does not tell the model that the user declined", async () => {
      const running = Promise.allSettled([gate.run(call("call-1"))]);
      await vi.waitFor(() => expect(events).toHaveLength(1));

      await stop();

      expect(await running).toMatchObject([{ status: "rejected" }]);
      expect(outcomes()).toStrictEqual(["cancelled"]);
    });

    it.each([
      ["the user stops", () => controller.abort()],
      [
        "the model uses a foreign tool",
        () => void gate.run(call("call-2", "row-1", "Bash")).catch(() => {}),
      ],
    ])("does not start an approved tool when %s at that moment", async (_, end) => {
      const move = store.move.bind(store);
      vi.spyOn(store, "move").mockImplementation(async (key, from, to, result) => {
        const moved = await move(key, from, to, result);
        if (to === "running") {
          end();
        }
        return moved;
      });
      const running = Promise.allSettled([gate.run(call("call-1"))]);
      await vi.waitFor(() => expect(events).toHaveLength(1));
      await gate.decide("call-1", true);
      await vi.waitFor(() => expect(controller.signal.aborted).toBe(true));
      await gate.close();

      expect(await running).toMatchObject([{ status: "rejected" }]);
      expect(deleteRow).not.toHaveBeenCalled();
      expect(states()).toStrictEqual(["cancelled"]);
      expect(outcomes()).toStrictEqual(["cancelled"]);
    });

    it("refuses an approval that comes at that moment", async () => {
      store = new SlowStore();
      gate = createGate();
      const running = Promise.allSettled([gate.run(call("call-1"))]);
      await vi.waitFor(() => expect(events).toHaveLength(1));

      const decided = Promise.allSettled([gate.decide("call-1", true)]);
      await stop();

      expect(await decided).toMatchObject([{ reason: { code: "approval-refused" } }]);
      expect(await running).toMatchObject([{ status: "rejected" }]);
      expect(states()).toStrictEqual(["cancelled"]);
      expect(outcomes()).toStrictEqual(["cancelled"]);
    });

    it("refuses an answer that comes after it", async () => {
      const running = Promise.allSettled([gate.run(call("call-1"))]);
      await vi.waitFor(() => expect(events).toHaveLength(1));

      controller.abort();
      await expect(gate.decide("call-1", false)).rejects.toMatchObject({
        code: "approval-refused",
      });
      await gate.close();

      await running;
      expect(outcomes()).toStrictEqual(["cancelled"]);
    });

    it("waits for a tool that is running", async () => {
      const tool = Promise.withResolvers<unknown>();
      deleteRow.mockReturnValueOnce(tool.promise);
      const running = runApproved("call-1");
      await vi.waitFor(() => expect(deleteRow).toHaveBeenCalled());

      const stopped = stop();
      tool.resolve("deleted");
      await stopped;

      expect(states()).toStrictEqual(["finished"]);
      expect(outcomes()).toStrictEqual(["finished"]);
      expect((await running).text).toBe('"deleted"');
    });

    it("reports a tool that does not stop in time, and does not wait longer", async () => {
      const tool = Promise.withResolvers<unknown>();
      deleteRow.mockReturnValueOnce(tool.promise);
      const running = runApproved("call-1");
      await vi.waitFor(() => expect(deleteRow).toHaveBeenCalled());

      await stop();
      expect(outcomes()).toStrictEqual(["failed"]);
      expect(JSON.stringify(events.at(-1))).toContain("may still take effect");

      tool.resolve(null);
      await running;
      expect(outcomes()).toStrictEqual(["failed"]);
    });
  });

  it("does not bother the user with input that the tool cannot take", async () => {
    const result = await gate.run(call("call-1", 7));

    expect(result).toMatchObject({ isError: true });
    expect(result.text).toContain("Invalid input");
    expect(events).toStrictEqual([]);
  });

  it("tells the model when a tool failed or its result was cut off", async () => {
    deleteRow.mockRejectedValueOnce(new Error("Row not found"));
    deleteRow.mockResolvedValueOnce("x".repeat(50_000));
    expect(await runApproved("call-1")).toStrictEqual({ text: "Row not found", isError: true });
    expect((await runApproved("call-2")).text).toMatch(/x\n\[Result cut off here/);
  });
});
