import { tmpdir } from "node:os";

import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";

import { JsonlLocalAgentStore } from "./sdk.ts";
import { TurnStore } from "./turn-store.ts";

it("waits for writes that are going on, and refuses later ones", async () => {
  const written: string[] = [];
  const slow = new JsonlLocalAgentStore(tmpdir());
  const writing = Promise.withResolvers<undefined>();
  const create = vi.spyOn(slow.checkpoints, "create").mockImplementation(async ({ blobId }) => {
    await writing.promise;
    written.push(blobId);
  });
  const turnStore = new TurnStore(slow);
  const write = (blobId: string) =>
    turnStore.store.checkpoints.create({ agentId: "agent", blobId, data: new Uint8Array() });

  void write("first").then(() => write("follow-up"));
  const closed = Effect.runPromise(turnStore.close);
  writing.resolve(undefined);
  await closed;
  void write("late");

  expect(written).toStrictEqual(["first", "follow-up"]);
  expect(create).toHaveBeenCalledTimes(2);
});
