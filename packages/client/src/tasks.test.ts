import { expect, it } from "vite-plus/test";

import type { Task } from "@clanki/contracts/chats/tasks";

import { getOngoingWork } from "./tasks.ts";

const toTask = (id: string, state: Task["state"]): Task => ({
  id,
  callId: id,
  title: id,
  state,
  requests: [],
});

it("says one thing about the background tasks, first of all that one needs the user", () => {
  const running = [toTask("a", "running"), toTask("b", "running")];
  const waiting = toTask("c", "waiting");
  const ended = toTask("d", "done");
  expect(getOngoingWork([...running, waiting])).toStrictEqual({
    type: "needs-user",
    task: waiting,
  });
  expect(getOngoingWork([...running, ended])).toStrictEqual({ type: "several", tasks: running });
  expect(getOngoingWork([ended, toTask("a", "running")])).toMatchObject({ type: "one" });
  expect(getOngoingWork([ended])).toBeNull();
});
