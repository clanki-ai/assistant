import { tmpdir } from "node:os";
import { setTimeout } from "node:timers/promises";

import { expect, it, vi } from "vite-plus/test";

import { JsonlLocalAgentStore } from "./sdk.ts";
import { TurnStore } from "./turn-store.ts";

it("waits for writes that are going on, and refuses later ones", async () => {
  const written: string[] = [];
  const slow = new JsonlLocalAgentStore(tmpdir());
  vi.spyOn(slow.checkpoints, "create").mockImplementation(async ({ blobId }) => {
    await setTimeout(20);
    written.push(blobId);
  });
  const turnStore = new TurnStore(slow);
  const write = (blobId: string) =>
    turnStore.store.checkpoints.create({ agentId: "agent", blobId, data: new Uint8Array() });

  void write("first").then(() => write("follow-up"));
  await turnStore.close();
  void write("late");
  await setTimeout(40);

  expect(written).toStrictEqual(["first", "follow-up"]);
});
