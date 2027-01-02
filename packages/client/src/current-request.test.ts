import { expect, it } from "vite-plus/test";

import type { QuestionPart } from "@clanki/contracts/chats/questions";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { ChatMessage, ChatPart } from "@clanki/contracts/chats/types";

import { findCurrentRequest } from "./current-request.ts";
import { findWish } from "./data/chats.ts";

const toCall = (id: string, state: ToolCallPart["state"]): ToolCallPart => ({
  type: "tool-call",
  id,
  name: "create_entity",
  input: {},
  state,
});
const toQuestion = (id: string, state: QuestionPart["state"]): QuestionPart => ({
  type: "question",
  id,
  questions: [{ question: "Which?", header: "", options: [], multiSelect: false }],
  state,
  reply: null,
});
const toChat = (...parts: ChatPart[]) => ({
  messages: [
    {
      id: 1,
      role: "assistant",
      status: "running",
      error: null,
      parts,
    } satisfies ChatMessage,
  ],
});
const toWish = (state: QuestionPart["state"]) =>
  findWish({ ...toChat(toQuestion("q", state)), parentId: null });

it("takes the first request that waits, and those of the background tasks last", () => {
  const tasks = [{ requests: [toCall("task", "waiting")] }];
  const chat = toChat(toCall("done", "finished"), toCall("a", "waiting"), toCall("b", "waiting"));
  expect(findCurrentRequest(chat, tasks)).toBe("a");
  expect(findCurrentRequest(toChat(toCall("done", "finished")), tasks)).toBe("task");
});

it("leaves out a question that stayed open while Clanki went on", () => {
  expect(findCurrentRequest(toChat(toQuestion("old", "open")), [])).toBeNull();
  expect(
    findCurrentRequest(toChat(toQuestion("old", "open"), toQuestion("new", "waiting")), []),
  ).toBe("new");
});

it("says of a question whether Clanki still waits for the answer", () => {
  expect(toWish("waiting")).toMatchObject({ messageId: 1, isWaiting: true });
  expect(toWish("open")).toMatchObject({ messageId: 1, isWaiting: false });
});
