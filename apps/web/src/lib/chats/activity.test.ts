import { describe, expect, it } from "vite-plus/test";

import { getAssistantActivity } from "./activity.ts";
import type { ChatMessage, ChatPart } from "@clanki/contracts/chats/types";

const answer = (status: ChatMessage["status"], ...parts: ChatPart[]): ChatMessage => ({
  id: 1,
  role: "assistant",
  status,
  error: null,
  parts,
});
const call = (state: "running" | "finished"): ChatPart => ({
  type: "tool-call",
  id: "call-1",
  name: "list_entities",
  input: {},
  state,
});

describe("getAssistantActivity", () => {
  it("shows that the assistant thinks before anything arrived", () => {
    expect(getAssistantActivity(answer("running"))).toMatchObject({ phase: "thinking" });
  });

  it("shows planning while a tool call is open", () => {
    expect(getAssistantActivity(answer("running", call("running")))).toMatchObject({
      phase: "planning",
    });
  });

  it("keeps the reasoning of a finished answer, without empty parts", () => {
    const message = answer(
      "done",
      { type: "reasoning", text: "First." },
      { type: "reasoning", text: " " },
      call("finished"),
      { type: "reasoning", text: "Then." },
      { type: "text", text: "Here it is." },
    );

    expect(getAssistantActivity(message)).toMatchObject({
      phase: "complete",
      thinking: "First.\n\nThen.",
      toolCalls: [{ name: "list_entities" }],
    });
  });

  it("shows nothing for a finished answer with only text", () => {
    expect(getAssistantActivity(answer("done", { type: "text", text: "Hi." }))).toBeNull();
  });
});
