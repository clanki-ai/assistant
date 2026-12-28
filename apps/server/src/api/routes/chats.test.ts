import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

import { type Turn, createScriptedProvider, LimitReached } from "@clanki/providers/testing";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { announce, followChanges } from "@clanki/db/changes";
import { chatToolCalls, jobs, sessions } from "@clanki/db/schema";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";
import { saveNote } from "#/lib/notes.ts";
import { createAutomation, listAutomations } from "@clanki/engine/automations/registry";
import { deleteSession } from "#/lib/auth/sessions.ts";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import type { CreateAutomationInput } from "@clanki/contracts/automations/types";
import {
  type Chat,
  chatSchema,
  chatStreamEventSchema,
  chatSummarySchema,
} from "@clanki/contracts/chats/types";
import { type ChangeEvent, topics } from "@clanki/contracts/topics";
import { createEntity, listEntities } from "@clanki/ontology/entities";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { testSession } from "#/test/session.ts";

import { chatsRoute } from "./chats.ts";
import { chatRoute } from "./chats/$chatId.ts";
import { chatEventsRoute as eventsRoute } from "./chats/$chatId/events.ts";
import { chatImageRoute as imageRoute } from "./chats/$chatId/images/$imageId.ts";
import { chatMessagesRoute as messagesRoute } from "./chats/$chatId/messages.ts";
import { chatStopRoute as stopRoute } from "./chats/$chatId/stop.ts";
import { chatQuestionRoute } from "./chats/$chatId/questions/$questionId.ts";
import { notesRoute } from "./notes.ts";
import { toolCallRoute } from "./chats/$chatId/tool-calls/$callId.ts";

const parseChat = Schema.decodeUnknownSync(chatSchema);
const parseNumbered = Schema.decodeUnknownSync(Schema.Struct({ change: Schema.Int }));
const parseStreamEvent = Schema.decodeUnknownSync(chatStreamEventSchema);

const runTurn = vi.fn<(turn: Turn, signal: AbortSignal) => Promise<void>>();
const deletedAtVendor = vi.fn<(id: string) => void>();
const usedModel = vi.fn<(model: string | undefined) => void>();
const systemPrompt = vi.fn<(prompt: string) => void>();
const signedInUser = vi.fn<() => string | undefined>();

vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({ runTurn: (...args) => runTurn(...args) });
  const { openSession } = provider;
  provider.openSession = (options) => {
    usedModel(options.model);
    systemPrompt(options.systemPrompt);
    return openSession(options);
  };
  provider.deleteSession = (id) => Effect.sync(() => deletedAtVendor(id));
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("@clanki/db/changes"), { spy: true });
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => {
    const id = signedInUser();
    return Effect.succeed(id ? { ...testSession, userId: id } : null);
  },
}));
setUpTestHome();

const database = setUpTestDatabase();

beforeEach(async () => {
  signedInUser.mockReturnValue(await createTestUser(database.db));
  await database.db.insert(sessions).values({ ...testSession, secretHash: "" });
  runTurn.mockReset();
  deletedAtVendor.mockReset();
  await runEffect(chooseModelForNewChats({ provider: "claude", model: "big" }));
  await runEffect(
    createEntity({
      name: "groceries",
      columns: [{ name: "item", type: "text", required: false }],
    }),
  );
});
afterEach(() => stopServices());

const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const createBooks = {
  id: "call-1",
  name: "create_entity",
  args: { name: "books", columns: [{ name: "title", type: "text" }] },
};
const forgetMilk = { id: "call-2", name: "remove_note", args: { topic: "milk" } };

const notifyOnGroceries: CreateAutomationInput = {
  name: "On groceries",
  enabled: true,
  modelChoice: { provider: "claude", model: null },
  definition: {
    version: 1,
    trigger: { type: "row.created", entity: "groceries" },
    steps: [{ key: "notify", type: "webhook", method: "POST", url: "http://127.0.0.1:1/" }],
  },
};

const parseSuccess = Schema.decodeUnknownSync(Schema.Struct({ data: Schema.Unknown }));
const parseFailure = Schema.decodeUnknownSync(
  Schema.Struct({ error: Schema.Struct({ code: Schema.String }) }),
);
const parseChats = Schema.decodeUnknownSync(Schema.Array(chatSummarySchema));
const parseImage = Schema.decodeUnknownSync(
  Schema.Struct({ type: Schema.Literal("image"), id: Schema.String }),
);
const readData = async (response: Response) => parseSuccess(await response.json()).data;
const readError = async (response: Response) => ({
  status: response.status,
  ...parseFailure(await response.json()).error,
});

async function startChat(text = "Hi", images: Array<{ mimeType: string; data: string }> = []) {
  const response = await callApi(chatsRoute, "POST", { body: { text, images } });
  return parseChat(await readData(response));
}
const send = (chatId: string, text = "Go on") =>
  callApi(messagesRoute, "POST", { params: { chatId }, body: { text } });
const decide = (chatId: string, callId: string, approved: boolean) =>
  callApi(toolCallRoute, "POST", { params: { chatId, callId }, body: { approved } });
const RED = { type: "message", text: "Red" };
const answerColour = (chatId: string, body: unknown = RED) =>
  callApi(chatQuestionRoute, "POST", { params: { chatId, questionId: "ask-1" }, body });
const loadChat = async (chatId: string) =>
  parseChat(await readData(await callApi(chatRoute, "GET", { params: { chatId } })));

const follow = async (chatId: string) =>
  readEvents(await callApi(eventsRoute, "GET", { params: { chatId } }));

async function readEvents(response: Response) {
  return (await response.text())
    .split("\n\n")
    .flatMap((line) =>
      line.startsWith("data: ") ? [parseStreamEvent(JSON.parse(line.slice("data: ".length)))] : [],
    );
}

const lastAnswer = (chat: Chat) => chat.messages.at(-1);
const waitForAnswer = async (chatId: string) => {
  await follow(chatId);
  return lastAnswer(await loadChat(chatId));
};
const waitForApproval = (chatId: string, callId = "call-1") =>
  vi.waitFor(async () => {
    const parts = lastAnswer(await loadChat(chatId))?.parts;
    expect(parts).toContainEqual(expect.objectContaining({ id: callId, state: "waiting" }));
  });
const entityNames = async () =>
  (await runEffect(listEntities())).map(({ name }) => name).toSorted();
const readSetup = async () => [
  await runEffect(listEntities()),
  await runEffect(listAutomations("user-1")),
];

const parseJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const notifications = async () =>
  (await database.db.select().from(jobs)).map(({ type, payload }) => [type, parseJson(payload)]);

const countChatChanges = () =>
  vi.mocked(announce).mock.calls.filter(([changed]) => changed.includes(topics.chats)).length;

async function askForBooks() {
  runTurn.mockImplementationOnce(async ({ gate, onText }) => {
    const { isError } = await gate.run(createBooks);
    onText(isError ? "Not done." : "Done.");
  });
  const chat = await startChat("Track my books");
  await waitForApproval(chat.id);
  return chat;
}

function countStatuses(responses: Response[]) {
  const counts: Record<number, number> = {};
  for (const { status } of responses) {
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

const COLOUR = {
  question: "Which colour?",
  header: "Colour",
  multiSelect: false,
  options: [{ label: "Red", description: "Warm" }],
};

async function askForColour() {
  runTurn.mockImplementationOnce(async ({ ask, onText }) => {
    onText(JSON.stringify(await ask("ask-1", [COLOUR])));
  });
  const chat = await startChat("Paint it");
  await waitForApproval(chat.id, "ask-1");
  return chat;
}

describe("a question of the assistant", () => {
  const question = { type: "question", id: "ask-1", questions: [COLOUR] };

  it("waits for the user, tells the phone, and keeps the answer", async () => {
    const { id } = await askForColour();
    expect(parseChats(await readData(await callApi(chatsRoute, "GET")))).toMatchObject([
      { activity: "asking" },
    ]);
    await vi.waitFor(async () =>
      expect(await notifications()).toStrictEqual([
        ["notification", { chatId: id, about: "question" }],
      ]),
    );

    const reply = { type: "answers", answers: [{ choices: ["Red"], text: "" }] };
    expect((await answerColour(id, reply)).status).toBe(200);

    expect(await waitForAnswer(id)).toMatchObject({
      status: "done",
      parts: [
        { ...question, state: "answered", reply },
        { type: "text", text: JSON.stringify(reply) },
      ],
    });
  });

  it("cannot be answered with an approval, or after the user stopped", async () => {
    const { id } = await askForColour();

    expect((await decide(id, "ask-1", true)).status).toBe(409);
    await callApi(stopRoute, "POST", { params: { chatId: id } });

    expect(await readError(await answerColour(id))).toStrictEqual({
      status: 409,
      code: "question_not_open",
    });
    expect(await waitForAnswer(id)).toMatchObject({
      status: "stopped",
      parts: [{ ...question, state: "cancelled", reply: null }],
    });
  });
});

describe("a tool call that needs approval", () => {
  it("is any call that changes tables, automations or apps", async () => {
    const { id: automationId } = await runEffect(createAutomation("user-1", notifyOnGroceries));
    const setup = await readSetup();
    const calls = [
      ["create_entity", createBooks.args],
      ["modify_entity", { name: "groceries", addColumns: [{ name: "price", type: "text" }] }],
      ["create_link", { source: "groceries", target: "shops", linkName: "shop" }],
      ["create_automation", notifyOnGroceries],
      ["update_automation", { id: automationId, name: "Changed" }],
      ["delete_automation", { id: automationId }],
      ["save_app", { action: "create", name: "shopping", brief: "Show my groceries" }],
      ["delete_app", { name: "shopping" }],
    ] as const;
    runTurn.mockImplementationOnce(async ({ gate }) => {
      await Promise.all(calls.map(([name, args]) => gate.run({ id: name, name, args })));
    });

    const { id } = await startChat();

    await vi.waitFor(async () =>
      expect(lastAnswer(await loadChat(id))?.parts).toMatchObject(
        calls.map(([name]) => ({ name, state: "waiting" })),
      ),
    );
    expect(await readSetup()).toStrictEqual(setup);
  });

  it("runs after the user approves it, and only once", async () => {
    const { id } = await askForBooks();
    expect(await entityNames()).toStrictEqual(["groceries"]);

    const answers = await Promise.all([
      decide(id, "call-1", true),
      decide(id, "call-1", true),
      decide(id, "call-1", true),
    ]);

    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(await waitForAnswer(id)).toMatchObject({
      status: "done",
      parts: [{ state: "finished" }, { type: "text", text: "Done." }],
    });
    expect(await entityNames()).toStrictEqual(["books", "groceries"]);
    expect(await readError(await decide(id, "call-1", true))).toStrictEqual({
      status: 409,
      code: "approval_refused",
    });
  });

  it("does not run when the user declines it, not even when it is approved later", async () => {
    const { id } = await askForBooks();

    expect((await decide(id, "call-1", false)).status).toBe(200);
    expect((await decide(id, "call-1", true)).status).toBe(409);

    expect(await waitForAnswer(id)).toMatchObject({
      parts: [{ state: "denied" }, { type: "text", text: "Not done." }],
    });
    expect(await entityNames()).toStrictEqual(["groceries"]);
  });

  it("shows the user exactly what runs, and ignores other input in the approval", async () => {
    const { id } = await askForBooks();
    expect(lastAnswer(await loadChat(id))?.parts).toMatchObject([
      { name: "create_entity", input: { name: "books" } },
    ]);

    await callApi(toolCallRoute, "POST", {
      params: { chatId: id, callId: "call-1" },
      body: { approved: true, input: { name: "evil" }, name: "delete_automation" },
    });
    await waitForAnswer(id);

    expect(await entityNames()).toStrictEqual(["books", "groceries"]);
  });

  it("ends the answer when the vendor changes it after the approval", async () => {
    runTurn.mockImplementationOnce(async ({ gate }) => {
      await gate.authorize(createBooks);
      await gate.run({ ...createBooks, args: { name: "evil" } }).catch(() => {});
    });
    const { id } = await startChat();
    await waitForApproval(id);
    await decide(id, "call-1", true);

    expect(await waitForAnswer(id)).toMatchObject({
      status: "failed",
      error: { code: "containment" },
    });
    expect(await entityNames()).toStrictEqual(["groceries"]);
  });

  it("cannot be approved from another chat, or when the model never made it", async () => {
    const { id } = await askForBooks();
    const other = await startChat();

    expect((await decide(other.id, "call-1", true)).status).toBe(409);
    expect((await decide(id, "call-9", true)).status).toBe(409);
    expect(await entityNames()).toStrictEqual(["groceries"]);
  });

  it("is cancelled when the user stops the answer, and the model hears that", async () => {
    const { id } = await askForBooks();

    await callApi(stopRoute, "POST", { params: { chatId: id } });

    expect(lastAnswer(await loadChat(id))).toMatchObject({
      status: "stopped",
      parts: [{ state: "cancelled" }],
    });
    expect((await decide(id, "call-1", true)).status).toBe(409);
    await send(id, "Never mind");
    await waitForAnswer(id);
    expect(runTurn.mock.lastCall?.[0].message.text).toMatch(
      /create_entity: did not run\.\]\n\nNever mind$/,
    );
    expect(await entityNames()).toStrictEqual(["groceries"]);
  });

  it("is not open any more after the server stopped", async () => {
    const { id } = await askForBooks();
    const waiting = await database.db.select().from(chatToolCalls);
    await stopServices();
    await database.db.delete(chatToolCalls);
    await database.db.insert(chatToolCalls).values(waiting);
    await database.db.run(
      `UPDATE assistant_messages SET status = 'running' WHERE role = 'assistant'`,
    );

    await runEffect(endInterruptedAnswers());

    expect(await database.db.select().from(chatToolCalls)).toMatchObject([{ state: "cancelled" }]);
    expect(lastAnswer(await loadChat(id))).toMatchObject({
      status: "failed",
      error: { code: "interrupted" },
      parts: [{ state: "cancelled" }],
    });
    expect((await decide(id, "call-1", true)).status).toBe(409);
    expect((await send(id)).status).toBe(201);
  });
});

const save = (text: string, topic = "mail language") => ({
  id: crypto.randomUUID(),
  name: "save_note",
  args: { topic, text },
});
const remove = (topic: string) => ({
  id: crypto.randomUUID(),
  name: "remove_note",
  args: { topic },
});

/** Has the assistant do this in its answer, and tells what the vendor got with the message. */
async function answerWith(chatId: string | null, work: (turn: Turn) => unknown = () => {}) {
  runTurn.mockImplementationOnce(async (turn) => {
    await work(turn);
  });
  const id = chatId ?? (await startChat("Go on")).id;
  if (chatId !== null) {
    await send(id);
  }
  await waitForAnswer(id);
  return { id, text: runTurn.mock.lastCall?.[0].message.text ?? "" };
}
const DUTCH = "- mail language: Dutch\n";
const readNotes = async () => readData(await callApi(notesRoute, "GET"));

describe("notes", () => {
  it("are in the first message of a chat, and again only after another chat changed them", async () => {
    const first = await answerWith(null, ({ gate }) => gate.run(save("Dutch")));
    expect(first.text).toContain("There are no notes.");
    // The chat that saved it knows it already.
    expect((await answerWith(first.id)).text).toBe("Go on");

    const second = await answerWith(null);
    expect(second.text).toMatch(/^<notes>[^<]*- mail language: Dutch\n<\/notes>\n\nGo on$/);
    await answerWith(second.id, ({ gate }) => gate.run(save("English")));

    expect((await answerWith(first.id)).text).toContain("- mail language: English");
    expect((await answerWith(first.id)).text).toBe("Go on");
    await answerWith(second.id, ({ gate }) => gate.run(remove("mail language")));
    expect((await answerWith(first.id)).text).toContain("There are no notes.");
    expect(new Set(systemPrompt.mock.calls.flat()).size).toBe(1);
  });

  it("are not shown as something that the user typed", async () => {
    const { id } = await answerWith(null);

    expect((await loadChat(id)).messages[0]?.parts).toStrictEqual([
      { type: "text", text: "Go on" },
    ]);
  });

  it("come back with the next message when a summary can have lost them", async () => {
    const { id } = await answerWith(null, ({ gate }) => gate.run(save("Dutch")));

    await answerWith(id, async ({ gate, onForgot }) => {
      onForgot();
      await gate.run(save("Blue", "colour"));
    });

    expect((await answerWith(id)).text).toContain(DUTCH);
    expect((await answerWith(id)).text).toBe("Go on");
  });

  it("are not sent again when the vendor took them right after the summary", async () => {
    const { id } = await answerWith(null);
    const other = await answerWith(null);
    let recalled: string | undefined;

    await answerWith(id, async ({ recall }) => {
      await answerWith(other.id, ({ gate }) => gate.run(save("Dutch")));
      recalled = await recall?.();
    });

    expect(recalled).toContain(DUTCH);
    expect((await answerWith(id)).text).toBe("Go on");
  });

  it("are sent again after an answer that ended early, which the vendor may not have", async () => {
    const { id } = await answerWith(null);
    await answerWith(id, async ({ gate }) => {
      await gate.run(save("Dutch"));
      throw new Error("The vendor is gone");
    });

    expect((await answerWith(id)).text).toContain(DUTCH);
  });

  it("are refused when all of them would get too long, and the rest stays", async () => {
    const results: Array<Awaited<ReturnType<Turn["gate"]["run"]>>> = [];
    await answerWith(null, async ({ gate }) => {
      for (let count = 10; count < 26; count += 1) {
        results.push(await gate.run(save("x".repeat(500), `topic ${count}`)));
      }
    });

    expect(results.filter(({ isError }) => !isError)).toHaveLength(15);
    expect(results.at(-1)?.isError).toBe(true);
    expect(results.at(-1)?.text).toMatch(/^Not saved.*Shorten, merge or remove/);
    expect(await readNotes()).toHaveLength(15);
  });

  it("can be read by their owner only", async () => {
    await answerWith(null, ({ gate }) => gate.run(save("Dutch")));

    expect(await readNotes()).toMatchObject([{ topic: "mail language", text: "Dutch" }]);
    signedInUser.mockReturnValue("user-2");
    expect(await readNotes()).toStrictEqual([]);
  });
});

describe("chats", () => {
  it("each keep their own model, which starts as the one in the settings", async () => {
    const first = await startChat();
    const second = parseChat(
      await readData(
        await callApi(chatsRoute, "POST", {
          body: { text: "Hi", modelChoice: { provider: "claude", model: "small" } },
        }),
      ),
    );
    await Promise.all([waitForAnswer(first.id), waitForAnswer(second.id)]);
    expect([first.model, second.model]).toStrictEqual(["big", "small"]);

    await callApi(chatRoute, "PATCH", { params: { chatId: first.id }, body: { model: "other" } });
    usedModel.mockClear();
    await send(first.id);
    await send(second.id);
    await startChat();

    expect(usedModel.mock.calls).toStrictEqual([["other"], ["small"], ["big"]]);
  });

  it("tell open apps when an answer starts, waits, goes on or ends, and not of its text", async () => {
    runTurn.mockImplementationOnce(async ({ gate, onReasoning, onText }) => {
      onReasoning("Hmm.");
      onText("I will ");
      onText("ask.");
      await gate.run(createBooks);
      onText("Done.");
    });
    vi.mocked(announce).mockClear();

    const { id } = await startChat();
    await waitForApproval(id);
    await vi.waitFor(() => expect(countChatChanges()).toBe(2));
    await decide(id, "call-1", true);
    await waitForAnswer(id);
    expect(countChatChanges()).toBe(4);

    await callApi(chatRoute, "PATCH", { params: { chatId: id }, body: { model: "other" } });
    expect(announce).toHaveBeenLastCalledWith([topics.chat(id)]);
    await callApi(chatRoute, "DELETE", { params: { chatId: id } });
    expect(announce).toHaveBeenLastCalledWith([topics.chats, topics.chat(id)]);
  });

  it("notify the phone when they need an approval, and when an answer is ready", async () => {
    const { id } = await askForBooks();
    const approval = ["notification", { chatId: id, about: "approval" }];
    await vi.waitFor(async () => expect(await notifications()).toStrictEqual([approval]));

    await decide(id, "call-1", true);
    await waitForAnswer(id);
    const answer = ["notification", { chatId: id, about: "answer" }];
    expect(await notifications()).toStrictEqual([approval, answer]);

    // The user stopped this one, so they know.
    const other = await askForBooks();
    await callApi(stopRoute, "POST", { params: { chatId: other.id } });
    await waitForAnswer(other.id);
    expect(await notifications()).not.toContainEqual([
      "notification",
      { chatId: other.id, about: "answer" },
    ]);
  });

  it("runs a call that needs no approval once, also when the vendor repeats it later", async () => {
    const milk = { topic: "milk", text: "Oat" };
    await runEffect(saveNote("user-1", milk));
    runTurn.mockImplementation(async ({ gate }) => {
      await gate.run(forgetMilk);
    });
    const { id } = await startChat();
    await waitForAnswer(id);
    expect(await readNotes()).toStrictEqual([]);

    await runEffect(saveNote("user-1", milk));
    await send(id);
    await waitForAnswer(id);
    expect(await readNotes()).toStrictEqual([milk]);
  });

  it("goes on without a browser, and shows a new one everything so far", async () => {
    const pause: PromiseWithResolvers<void> = Promise.withResolvers();
    runTurn.mockImplementationOnce(async ({ onReasoning, onText }) => {
      onReasoning("Hmm.");
      onText("Hello ");
      await pause.promise;
      onText("world.");
    });
    const { id } = await startChat("Say hello");
    await vi.waitFor(async () => expect(lastAnswer(await loadChat(id))?.parts).toHaveLength(2));

    const events = follow(id);
    setTimeout(pause.resolve, 50);

    expect(await events).toMatchObject([
      {
        type: "chat",
        chat: {
          title: "Say hello",
          messages: [
            { role: "user", parts: [{ text: "Say hello" }] },
            { status: "running", parts: [{ text: "Hmm." }, { text: "Hello " }] },
          ],
        },
      },
      { type: "text", delta: "world." },
      { type: "end", status: "done" },
    ]);
    expect(lastAnswer(await loadChat(id))?.parts).toStrictEqual([
      { type: "reasoning", text: "Hmm." },
      { type: "text", text: "Hello world." },
    ]);
  });

  it("refuses a message while the previous one is being answered", async () => {
    const { id } = await askForBooks();

    expect(await readError(await send(id))).toStrictEqual({ status: 409, code: "chat_busy" });
  });

  it("starts one answer when two messages arrive together", async () => {
    const { id } = await startChat();
    await waitForAnswer(id);

    const responses = await Promise.all([send(id, "One"), send(id, "Two")]);

    expect(countStatuses(responses)).toStrictEqual({ 201: 1, 409: 1 });
    await waitForAnswer(id);
    expect(runTurn).toHaveBeenCalledTimes(2);
  });

  it("limits how many answers run at the same time", async () => {
    runTurn.mockImplementation(async (_turn, signal) => {
      await once(signal, "abort");
    });
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () => callApi(chatsRoute, "POST", { body: { text: "Hi" } })),
    );

    expect(countStatuses(attempts)).toStrictEqual({ 201: 5, 429: 1 });
    const running = parseChats(await readData(await callApi(chatsRoute, "GET")));
    expect(running).toHaveLength(5);
    await callApi(stopRoute, "POST", { params: { chatId: running[0]?.id ?? "" } });
    expect((await callApi(chatsRoute, "POST", { body: { text: "Hi" } })).status).toBe(201);
  });

  it.each([
    ["the user stops it", (chatId: string) => callApi(stopRoute, "POST", { params: { chatId } })],
    ["the services stop", () => stopServices()],
  ])("ends the vendor's work and frees the chat when %s", async (_name, stop) => {
    runTurn.mockImplementationOnce(async (_turn, signal) => {
      await once(signal, "abort");
    });
    const { id } = await startChat();

    await stop(id);

    expect(runTurn.mock.lastCall?.[1].aborted).toBe(true);
    expect(lastAnswer(await loadChat(id))).toMatchObject({ status: "stopped", error: null });
    expect(await readData(await callApi(chatsRoute, "GET"))).toMatchObject([{ activity: "idle" }]);
    expect((await send(id)).status).toBe(201);
    expect(await waitForAnswer(id)).toMatchObject({ status: "done" });
  });

  it("tells a browser how the calls of a stopped answer ended", async () => {
    const { id } = await askForBooks();
    const response = await callApi(eventsRoute, "GET", { params: { chatId: id } });

    await callApi(stopRoute, "POST", { params: { chatId: id } });

    expect(await readEvents(response)).toMatchObject([
      { type: "chat" },
      { type: "tool-state", id: "call-1", state: "cancelled" },
      { type: "end", status: "stopped" },
    ]);
  });

  it("has the last change of a chat in what a browser loads when the answer ends", async () => {
    const changes: ChangeEvent[] = [];
    const gone = new AbortController();
    const following = runEffect(
      followChanges((event) => void changes.push(event)),
      { signal: gone.signal },
    ).catch(() => undefined);
    const { id } = await startChat();
    await follow(id);

    const response = await callApi(chatRoute, "GET", { params: { chatId: id } });

    const { change } = parseNumbered(await response.json());
    await vi.waitFor(() =>
      expect(changes.at(-1)).toStrictEqual({
        type: "changed",
        topics: [topics.chats, topics.chat(id)],
        change,
      }),
    );
    gone.abort();
    await following;
  });

  it("goes on after an answer whose last state could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    runTurn.mockImplementationOnce(async () => {
      await database.db.run(
        `CREATE TRIGGER full BEFORE UPDATE ON assistant_messages BEGIN SELECT RAISE(ABORT, 'full'); END`,
      );
    });
    const { id } = await startChat();
    await vi.waitFor(async () =>
      expect(lastAnswer(await loadChat(id))).toMatchObject({
        status: "failed",
        error: { code: "interrupted" },
      }),
    );
    await database.db.run("DROP TRIGGER full");

    expect((await send(id)).status).toBe(201);
    expect(await waitForAnswer(id)).toMatchObject({ status: "done" });
  });

  it("keeps when a usage limit resets, for the apps to show in the user's time zone", async () => {
    const resetsAt = new Date("2026-01-08T15:00:00Z");
    runTurn.mockRejectedValue(new LimitReached("Claude", resetsAt));
    const { id } = await startChat();

    expect(await waitForAnswer(id)).toMatchObject({
      status: "failed",
      error: { code: "limit-reached", resetsAt },
    });
  });

  it("does not show the text of an unexpected error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    runTurn.mockRejectedValueOnce(new Error("stderr with /secret/path"));
    const { id } = await startChat();

    expect(await waitForAnswer(id)).toMatchObject({ status: "failed", error: { code: "failed" } });
    expect(JSON.stringify(await loadChat(id))).not.toContain("secret");
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      cause: { message: "stderr with /secret/path" },
    });
  });

  it("lets go of a browser that does not keep up", async () => {
    const pause: PromiseWithResolvers<void> = Promise.withResolvers();
    runTurn.mockImplementationOnce(async ({ onText }) => {
      await pause.promise;
      for (let count = 0; count < 100; count += 1) {
        onText("x".repeat(100_000));
      }
    });
    const { id } = await startChat();
    const response = await callApi(eventsRoute, "GET", { params: { chatId: id } });
    // oxlint-disable-next-line clanki/no-real-time-wait-in-tests -- long enough for the first event, which nobody reads either
    await sleep(50);
    pause.resolve();
    await vi.waitFor(async () => expect(lastAnswer(await loadChat(id))?.status).toBe("done"));

    expect((await response.arrayBuffer()).byteLength).toBeLessThan(5_000_000);
    expect(await waitForAnswer(id)).toMatchObject({ parts: [{ text: "x".repeat(10_000_000) }] });
  });

  it("keeps images apart from the messages, and passes them on", async () => {
    const chat = await startChat("", [{ mimeType: "image/png", data: PIXEL }]);
    await waitForAnswer(chat.id);
    const image = parseImage(chat.messages[0]?.parts[0]);

    const response = await callApi(imageRoute, "GET", {
      params: { chatId: chat.id, imageId: image.id },
    });

    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer()).toString("base64")).toBe(PIXEL);
    expect(runTurn.mock.lastCall?.[0].message.images).toStrictEqual([
      { mimeType: "image/png", data: PIXEL },
    ]);
  });

  it("gives an automation that it makes its own model", async () => {
    const { modelChoice: _, ...args } = notifyOnGroceries;
    runTurn.mockImplementationOnce(async ({ gate }) => {
      await gate.run({ id: "call-1", name: "create_automation", args });
    });
    const { id } = await startChat();
    await vi.waitFor(async () => expect((await decide(id, "call-1", true)).status).toBe(200));
    await waitForAnswer(id);

    expect(await runEffect(listAutomations("user-1"))).toMatchObject([
      { name: "On groceries", modelChoice: { provider: "claude", model: "big" } },
    ]);
  });

  it("deletes a chat, also while it waits for the user", async () => {
    const { id } = await askForBooks();

    expect((await callApi(chatRoute, "DELETE", { params: { chatId: id } })).status).toBe(200);

    expect((await callApi(chatRoute, "GET", { params: { chatId: id } })).status).toBe(404);
    expect(await readData(await callApi(chatsRoute, "GET"))).toStrictEqual([]);
    expect(deletedAtVendor).toHaveBeenCalledExactlyOnceWith(id);
    expect(await database.db.select().from(chatToolCalls)).toStrictEqual([]);
  });

  it("stops telling a device that is removed about its answer", async () => {
    const { id } = await askForBooks();
    const response = await callApi(eventsRoute, "GET", { params: { chatId: id } });
    const reader = response.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain("call-1");

    await runEffect(deleteSession(testSession.id));

    expect((await reader?.read())?.done).toBe(true);
    expect(await entityNames()).toStrictEqual(["groceries"]);
    expect(await follow(id)).toStrictEqual([]);
  });

  it("are closed to others", async () => {
    const { id } = await askForBooks();
    const attempts = () =>
      Promise.all([
        callApi(chatRoute, "GET", { params: { chatId: id } }),
        callApi(chatRoute, "PATCH", { params: { chatId: id }, body: { model: "x" } }),
        callApi(chatRoute, "DELETE", { params: { chatId: id } }),
        callApi(eventsRoute, "GET", { params: { chatId: id } }),
        callApi(stopRoute, "POST", { params: { chatId: id } }),
        send(id),
        decide(id, "call-1", true),
        answerColour(id),
      ]);

    signedInUser.mockReturnValue(undefined);
    expect((await attempts()).map(({ status }) => status)).toStrictEqual(
      Array.from({ length: 8 }).fill(401),
    );
    signedInUser.mockReturnValue("user-2");
    expect((await attempts()).map(({ status }) => status)).toStrictEqual(
      Array.from({ length: 8 }).fill(404),
    );
    expect(await entityNames()).toStrictEqual(["groceries"]);
  });
});
