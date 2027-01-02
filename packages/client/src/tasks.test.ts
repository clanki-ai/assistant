import { expect, it } from "vite-plus/test";

import type { Task } from "@clanki/contracts/chats/tasks";

import { getActivity, getOngoingWork } from "./tasks.ts";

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
  expect(getOngoingWork([...running, waiting, toTask("e", "waiting")])).toStrictEqual({
    type: "needs-user",
    task: waiting,
  });
  expect(getOngoingWork([...running, ended])).toStrictEqual({ type: "several", tasks: running });
  expect(getOngoingWork([ended, toTask("a", "running")])).toMatchObject({ type: "one" });
  expect(getOngoingWork([ended])).toBeNull();
});

it("works for as long as a background task runs, unless something needs the user", () => {
  const idle = { id: "thread", activity: "idle" } as const;
  const running = toTask("a", "running");
  expect(getActivity(idle, [running])).toBe("running");
  expect(getActivity(idle, [running, toTask("b", "waiting")])).toBe("asking");
  expect(getActivity({ ...idle, activity: "waiting" }, [running])).toBe("waiting");
  expect(getActivity(idle, [toTask("a", "done")])).toBe("idle");
});
