import { expect, it } from "vite-plus/test";

import { STAY_SILENT_TOOL, withoutSilence } from "./silence.ts";
import type { TaskReport } from "./tasks.ts";
import type { ChatMessage, ChatPart } from "./types.ts";

const message = (role: ChatMessage["role"], name: string, ...parts: ChatPart[]) => ({
  name,
  role,
  parts,
});

const report = (name: string, status: TaskReport["status"]) =>
  message("clanki", name, {
    type: "report",
    taskId: name,
    title: name,
    status,
    error: null,
    text: "",
  });

const answer = (name: string) => message("assistant", name, { type: "text", text: name });

const silence = message("assistant", "silence", {
  type: "tool-call",
  id: "call",
  name: STAY_SILENT_TOOL,
  input: {},
  state: "finished",
});

it("hides a silent answer and the finished tasks that it was about", () => {
  const shown = withoutSilence([
    report("told", "done"),
    answer("Your trip is planned."),
    report("failed", "failed"),
    report("nothing new", "done"),
    silence,
    report("next", "done"),
  ]);

  expect(shown.map(({ name }) => name)).toStrictEqual([
    "told",
    "Your trip is planned.",
    "failed",
    "next",
  ]);
});
