import { expect, it } from "vite-plus/test";

import type { ChatMessage } from "@clanki/contracts/chats/types";

import { getFaceState } from "./face.ts";

const answer: ChatMessage = { id: 2, role: "assistant", status: "running", error: null, parts: [] };
const search: ChatMessage["parts"][number] = {
  type: "tool-call",
  id: "call-1",
  name: "web_search",
  input: { query: "films" },
  state: "running",
};
const text: ChatMessage["parts"][number] = { type: "text", text: "Here is" };

it("thinks until the answer is being written, also after a step", () => {
  const sent: ChatMessage = { ...answer, id: 1, role: "user", status: "done", parts: [text] };
  expect(getFaceState("running", undefined)).toBe("thinking");
  expect(getFaceState("running", { messages: [sent] })).toBe("thinking");
  expect(getFaceState("running", { messages: [sent, answer] })).toBe("thinking");
  expect(getFaceState("running", { messages: [sent, { ...answer, parts: [text, search] }] })).toBe(
    "thinking",
  );
  const finished = { ...search, state: "finished" as const };
  expect(
    getFaceState("running", { messages: [sent, { ...answer, parts: [finished, text] }] }),
  ).toBe("writing");
});

it("rests when nothing runs, and stands still when the user has to do something", () => {
  const written = { messages: [{ ...answer, parts: [text] }] };
  expect(getFaceState("idle", written)).toBe("resting");
  expect(getFaceState("waiting", written)).toBe("still");
  expect(getFaceState("asking", written)).toBe("still");
});
