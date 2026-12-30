import { expect, it } from "vite-plus/test";

import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { ChatMessage } from "@clanki/contracts/chats/types";

import { getMessageItems } from "./message-items.ts";

const thread = { parentId: null };
const task = { parentId: "thread" };
const answer: ChatMessage = { id: 2, role: "assistant", status: "done", error: null, parts: [] };
const offer: ToolCallPart = {
  type: "tool-call",
  id: "call-1",
  name: "offer_server",
  input: { server: "linear" },
  state: "finished",
};
const waitingCall: ToolCallPart = {
  type: "tool-call",
  id: "call-2",
  name: "delete_rows",
  input: { entity: "films", ids: [1] },
  state: "waiting",
};
const getTypes = (chat: typeof thread | typeof task, message: ChatMessage) =>
  getMessageItems(chat, message, true).map(({ item }) => item.type);

it("shows nothing of a message with only thoughts and empty text", () => {
  const parts: ChatMessage["parts"] = [
    { type: "reasoning", text: "Hmm" },
    { type: "text", text: "\n" },
  ];
  expect(getTypes(thread, { ...answer, parts })).toStrictEqual([]);
});

it("shows the parts in order, and then how the answer goes or ended", () => {
  const parts: ChatMessage["parts"] = [{ type: "text", text: "Look" }, offer];
  expect(getTypes(thread, { ...answer, status: "running", parts })).toStrictEqual([
    "answer",
    "server-offer",
    "current-step",
  ]);
  const error = { code: "interrupted", message: "Clanki was interrupted." };
  expect(getTypes(thread, { ...answer, status: "failed", error, parts })).toStrictEqual([
    "answer",
    "server-offer",
    "failed",
  ]);
});

it("shows what a task asks only in the thread", () => {
  const message: ChatMessage = { ...answer, status: "running", parts: [waitingCall] };
  expect(getTypes(thread, message)).toContain("approval");
  expect(getTypes(task, message)).not.toContain("approval");
});

it("lets the user take back only what still waits", () => {
  const message: ChatMessage = { ...answer, role: "user", parts: [{ type: "text", text: "Hi" }] };
  expect(getTypes(thread, { ...message, status: "waiting" })).toStrictEqual([
    "user-text",
    "waiting",
  ]);
  expect(getTypes(thread, message)).toStrictEqual(["user-text"]);
});

const typesOfCall = (call: Partial<ToolCallPart>) =>
  getTypes(thread, { ...answer, parts: [{ ...waitingCall, ...call }] });

it("shows a call only while it waits for the user, whatever they decide", () => {
  const input = { name: "films", columns: [] };
  expect(typesOfCall({ name: "create_entity", input })).toStrictEqual(["approval"]);
  expect(typesOfCall({ name: "create_entity", input, state: "finished" })).toStrictEqual([]);
  expect(typesOfCall({ name: "create_entity", input, state: "denied" })).toStrictEqual([]);
});

const saveApp = (id: string, action: "create" | "change", state: ToolCallPart["state"]) => ({
  type: "tool-call" as const,
  id,
  name: "save_app",
  input: { action, name: "parcels-this-week", brief: "Show my parcels.", tables: ["parcels"] },
  state,
});
const getItems = (message: Partial<ChatMessage>) =>
  getMessageItems(thread, { ...answer, ...message }, true).map(({ item }) => item);
const app = { slug: "parcels-this-week", icon: null, isNew: true, isMaking: false };

it("shows an app below the answer, once for all the calls that made it", () => {
  const text = { type: "text", text: "Here it is." } as const;
  const parts = [saveApp("1", "create", "finished"), saveApp("2", "change", "finished"), text];
  expect(getItems({ parts })).toStrictEqual([
    { type: "answer", text: "Here it is." },
    { type: "app", app },
  ]);
  expect(getItems({ parts: [saveApp("1", "change", "finished")] })).toStrictEqual([
    { type: "app", app: { ...app, isNew: false } },
  ]);
  expect(getItems({ parts: [saveApp("1", "create", "failed")] })).toStrictEqual([]);
});

it("shows only the app while the AI makes it", () => {
  const parts = [saveApp("1", "create", "running")];
  expect(getItems({ status: "running", parts })).toStrictEqual([
    { type: "app", app: { ...app, isMaking: true } },
  ]);
});
