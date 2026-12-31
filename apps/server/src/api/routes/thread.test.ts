import { once } from "node:events";

import { LimitReached, type Turn, createScriptedProvider } from "@clanki/providers/testing";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { scheduledTaskSchema, taskSchema } from "@clanki/contracts/chats/tasks";
import { isSilent } from "@clanki/contracts/chats/silence";
import { chatSchema, chatStreamEventSchema, threadSchema } from "@clanki/contracts/chats/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { automationRuns, automations, chatMessages, jobs, sessions } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { Automations, createAutomation } from "@clanki/engine/automations";
import { JobRunner } from "@clanki/engine/jobs";
import { listEntities } from "@clanki/ontology/entities";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";
import type * as Store from "#/lib/chats/store.ts";
import {
  leaveQuestionsOpen,
  listTaskRows,
  saveAnswer,
  saveAnswerParts,
} from "#/lib/chats/store.ts";
import { cleanUpChats, startDeliveringMessages, stopAllChats } from "#/lib/chats/index.ts";
import { listNotes } from "#/lib/notes.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

import { chatRoute } from "./chats/$chatId.ts";
import { chatEventsRoute } from "./chats/$chatId/events.ts";
import { chatMessagesRoute } from "./chats/$chatId/messages.ts";
import { chatMessageRoute } from "./chats/$chatId/messages/$messageId.ts";
import { chatQuestionRoute } from "./chats/$chatId/questions/$questionId.ts";
import { chatTasksRoute } from "./chats/$chatId/tasks.ts";
import { toolCallRoute } from "./chats/$chatId/tool-calls/$callId.ts";
import { scheduledTasksRoute } from "./scheduled-tasks.ts";
import { scheduledTaskRoute } from "./scheduled-tasks/$taskId.ts";
import { threadRoute } from "./thread.ts";

type Work = (turn: Turn, signal: AbortSignal) => unknown;
/** What the assistant does with a message that has this text. It answers "Ok." to any other. */
const script = new Map<string, Work>();
const heard: string[] = [];
const openedWith = vi.fn<(toolNames: string[]) => void>();
/** What each message in `heard` went to. */
const sessionsOpened: Array<{
  provider: string;
  model: string | undefined;
  id: string | undefined;
}> = [];

vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: async (turn, signal) => {
      const { text } = turn.message;
      heard.push(text);
      // It must not act on old messages.
      const asked = text.replace(/<handover>[^]*<\/handover>/, "");
      const work = [...script].find(([part]) => asked.includes(part))?.[1];
      if (work) {
        await work(turn, signal);
      } else {
        turn.onText("Ok.");
      }
    },
  });
  return {
    ...(await importOriginal()),
    createProvider: (name) => ({
      ...provider,
      displayName: name === "grok" ? "Grok" : "Claude",
      fileTypes: name === "grok" ? [] : provider.fileTypes,
      openSession: (options) => {
        openedWith(options.tools.map((tool) => tool.name));
        sessionsOpened.push({ provider: name, model: options.model, id: options.id });
        return provider.openSession(options);
      },
    }),
  };
});
vi.mock(import("@clanki/db/changes"), { spy: true });
vi.mock(import("#/lib/chats/store.ts"), { spy: true });
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed({ ...testSession, userId: "user-1" }),
}));
setUpTestHome();
const database = setUpTestDatabase();

/** As `startRuntime()` does it, after a crash or a normal stop. */
async function startServer() {
  await runEffect(cleanUpChats);
  await runEffect(startDeliveringMessages);
}

beforeEach(async () => {
  await createTestUser(database.db);
  await database.db.insert(sessions).values({ ...testSession, secretHash: "" });
  script.clear();
  heard.length = 0;
  sessionsOpened.length = 0;
  openedWith.mockReset();
  await runEffect(chooseModelForNewChats({ provider: "claude", model: "big" }));
  await startServer();
});
afterEach(() => stopServices());

const dataOf = <T>(schema: Schema.Decoder<T>) => {
  const parse = Schema.decodeUnknownSync(Schema.Struct({ data: schema }));
  return async (response: Response) => parse(await response.json()).data;
};
const readChat = dataOf(chatSchema);
const readThread = dataOf(threadSchema);
const parseEvent = Schema.decodeUnknownSync(Schema.fromJsonString(chatStreamEventSchema));
const readTasks = dataOf(Schema.Array(taskSchema));

const readScheduled = dataOf(Schema.Array(scheduledTaskSchema));

const startChat = async (text: string) =>
  (await readChat(await callApi(threadRoute, "POST", { body: { text, images: [] } }))).id;
const send = (chatId: string, text: string) =>
  callApi(chatMessagesRoute, "POST", { params: { chatId }, body: { text } });
const takeBack = (chatId: string, messageId = 0) =>
  callApi(chatMessageRoute, "DELETE", { params: { chatId, messageId: String(messageId) } });
const loadThread = async () => readThread(await callApi(threadRoute, "GET"));
const startOver = () => callApi(threadRoute, "DELETE");
const load = async (chatId: string) =>
  readChat(await callApi(chatRoute, "GET", { params: { chatId } }));
const loadTasks = async (chatId: string) =>
  readTasks(await callApi(chatTasksRoute, "GET", { params: { chatId } }));

const settled = (chatId: string, count: number) =>
  vi.waitFor(async () => {
    const chat = await load(chatId);
    expect(chat.messages).toHaveLength(count);
    expect(chat.messages.at(-1)).toMatchObject({ role: "assistant" });
    expect(chat.messages.at(-1)?.status).not.toBe("running");
    return chat;
  });
const findTask = async (chatId: string, title: string) => {
  const task = (await loadTasks(chatId)).find((candidate) => candidate.title === title);
  return task ?? expect.fail(`There is no task "${title}"`);
};
const waitForState = (chatId: string, title: string, state: string) =>
  vi.waitFor(async () => {
    const task = await findTask(chatId, title);
    expect(task.state).toBe(state);
    return task;
  });

const call = ({ gate }: Turn, name: string, args: unknown) =>
  gate.run({ id: crypto.randomUUID(), name, args });
const startTask = (turn: Turn, title: string) =>
  call(turn, "start_background_task", { title, brief: `Brief of ${title}` });

/** A task that answers once the test says so. */
function scriptTask(title: string, answer = `Result of ${title}`) {
  const pause: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set(`Brief of ${title}`, async ({ onText }, signal) => {
    await Promise.race([pause.promise, once(signal, "abort")]);
    if (!signal.aborted) {
      onText(answer);
    }
  });
  return { finish: () => pause.resolve() };
}

async function startWithTasks(...titles: string[]) {
  script.set("Start them", async (turn) => {
    for (const title of titles) {
      await startTask(turn, title);
    }
    turn.onText("Started.");
  });
  const id = await startChat("Start them");
  await settled(id, 2);
  return id;
}
const reportsIn = (texts: string[]) => texts.filter((text) => text.includes("<task_report>"));

it("reports what tasks found by itself, while the user goes on talking", async () => {
  const tasks = { first: scriptTask("First"), second: scriptTask("Second") };
  const busy: PromiseWithResolvers<void> = Promise.withResolvers();
  const chatId = await startWithTasks("First", "Second");
  expect(await loadTasks(chatId)).toMatchObject([
    { title: "First", state: "running" },
    { title: "Second", state: "running" },
  ]);

  script.set("Talk on", async ({ onText }) => {
    await busy.promise;
    onText("Sure.");
  });
  expect((await send(chatId, "Talk on")).status).toBe(201);
  tasks.first.finish();
  tasks.second.finish();
  await waitForState(chatId, "First", "done");
  await waitForState(chatId, "Second", "done");
  expect(reportsIn(heard)).toStrictEqual([]);
  busy.resolve();

  const { messages } = await settled(chatId, 7);
  expect(messages.slice(3)).toMatchObject([
    { role: "assistant", parts: [{ text: "Sure." }] },
    { role: "clanki", parts: [{ title: "First", status: "done", text: "Result of First" }] },
    { role: "clanki", parts: [{ title: "Second", status: "done", text: "Result of Second" }] },
    { role: "assistant", parts: [{ text: "Ok." }] },
  ]);
  expect(reportsIn(heard)).toHaveLength(1);
});

it("notifies the phone when the chat answered a report, and not of the task itself", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  await database.db.delete(jobs);
  finish();
  await settled(chatId, 4);

  expect(await database.db.select().from(jobs)).toMatchObject([
    { type: "notification", payload: JSON.stringify({ chatId, about: "answer", text: "Ok." }) },
  ]);
});

it("stays silent about a report that adds nothing, without a notification", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  await database.db.delete(jobs);
  script.set("<task_report>", async (turn) => {
    await call(turn, "stay_silent", {});
    turn.onText("I stayed silent.");
  });
  finish();

  const { messages } = await settled(chatId, 4);
  expect(messages.map(isSilent)).toStrictEqual([false, false, false, true]);
  expect(messages[3]).toMatchObject({ status: "done", error: null });
  expect(await findTask(chatId, "Trip")).toMatchObject({ state: "done" });
  expect(await database.db.select().from(jobs)).toStrictEqual([]);
});

async function tryToStaySilent(turn: Turn, work?: Promise<unknown>) {
  await work;
  const { isError } = await call(turn, "stay_silent", {});
  turn.onText("Here it is.");
  return !isError;
}

it("does not stay silent when the user wrote something as well", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  const busy = holdAnswer("Hold");
  await send(chatId, "Hold");
  await send(chatId, "And tomorrow?");
  finish();
  await waitForState(chatId, "Trip", "done");
  let wasSilent: boolean | undefined;
  script.set("<task_report>", async (turn) => {
    wasSilent = await tryToStaySilent(turn);
  });
  busy.finish();

  const { messages } = await settled(chatId, 7);
  expect(wasSilent).toBe(false);
  expect(messages.some(isSilent)).toBe(false);
});

it.each([
  [
    "started a task",
    async (turn: Turn, chatId: string) => {
      await startTask(turn, "Next");
      // A real assistant takes longer to go on than the server to save this.
      await vi.waitFor(async () =>
        expect((await load(chatId)).messages.at(-1)?.parts).toMatchObject([{ state: "finished" }]),
      );
    },
  ],
  [
    "had something approved",
    async ({ gate }: Turn, chatId: string) => {
      const creating = gate.run(createEntity("call-1", "books"));
      await vi.waitFor(async () =>
        expect(await loadThread()).toMatchObject({ activity: "waiting" }),
      );
      await callApi(toolCallRoute, "POST", {
        params: { chatId, callId: "call-1" },
        body: { decision: "approve" },
      });
      await creating;
    },
  ],
])("does not stay silent about a report when it %s", async (_name, work) => {
  const { finish } = scriptTask("Trip");
  scriptTask("Next");
  const chatId = await startWithTasks("Trip");
  let wasSilent: boolean | undefined;
  script.set("<task_report>", async (turn) => {
    wasSilent = await tryToStaySilent(turn, work(turn, chatId));
  });
  finish();

  const { messages } = await settled(chatId, 4);
  expect(wasSilent).toBe(false);
  expect(messages.some(isSilent)).toBe(false);
});

it("has the call of a task that needs the user in the thread, until the user decided", async () => {
  const saving = Promise.withResolvers<null>();
  script.set("Brief of Books", async (turn) => {
    const columns = [{ name: "title", type: "text" }];
    await turn.gate.run({ id: "call-1", name: "create_entity", args: { name: "books", columns } });
    await saving.promise;
    turn.onText("The table is there.");
  });
  const chatId = await startWithTasks("Books");
  const task = await waitForState(chatId, "Books", "waiting");
  await vi.waitFor(async () =>
    expect(await database.db.select().from(jobs)).toMatchObject([
      { payload: JSON.stringify({ chatId, taskId: task.id, about: "approval" }) },
    ]),
  );
  expect(task.requests).toMatchObject([
    { type: "tool-call", id: "call-1", name: "create_entity", input: { name: "books" } },
  ]);
  const countChanges = () =>
    vi.mocked(announce).mock.calls.filter(([changed]) => changed.includes(topics.tasks(chatId)))
      .length;
  await vi.waitFor(() => expect(countChanges()).toBe(2));
  expect(await runEffect(listEntities())).toStrictEqual([]);

  await callApi(toolCallRoute, "POST", {
    params: { chatId: task.id, callId: "call-1" },
    body: { decision: "approve" },
  });
  expect(await waitForState(chatId, "Books", "running")).toMatchObject({ requests: [] });
  saving.resolve(null);

  await settled(chatId, 4);
  // When it starts, waits, goes on and ends.
  expect(countChanges()).toBe(4);
  expect(await findTask(chatId, "Books")).toMatchObject({ state: "done", requests: [] });
  expect(await runEffect(listEntities())).toMatchObject([{ name: "books" }]);
  expect(reportsIn(heard)[0]).toContain("The table is there.");
});

it("tells open apps about each approval of a task that waits for several", async () => {
  script.set("Brief of Tables", async ({ gate }) => {
    await Promise.all([
      gate.run(createEntity("call-1", "books")),
      gate.run(createEntity("call-2", "films")),
    ]);
  });
  const chatId = await startWithTasks("Tables");
  const waitForRequests = (...ids: string[]) =>
    vi.waitFor(async () => {
      const task = await findTask(chatId, "Tables");
      expect(task.requests.map(({ id }) => id)).toStrictEqual(ids);
      return task;
    });
  const { id } = await waitForRequests("call-1", "call-2");
  vi.mocked(announce).mockClear();

  await callApi(toolCallRoute, "POST", {
    params: { chatId: id, callId: "call-1" },
    body: { decision: "deny" },
  });

  expect(await waitForRequests("call-2")).toMatchObject({ state: "waiting" });
  expect(vi.mocked(announce).mock.calls.flatMap(([changed]) => changed)).toContain(
    topics.tasks(chatId),
  );
});

it("leads a notification about a task to the thread, and tells the thread what the task waits for", async () => {
  scriptQuestion("Brief of Trip");
  const chatId = await startWithTasks("Trip");
  const { id, requests } = await waitForState(chatId, "Trip", "waiting");
  expect(requests).toMatchObject([{ type: "question", id: "ask-1", questions: [DATE] }]);
  await vi.waitFor(async () => {
    const payloads = (await database.db.select().from(jobs)).map(({ payload }) => payload);
    expect(payloads).toContain(
      JSON.stringify({ chatId, taskId: id, about: "question", text: DATE.question }),
    );
  });
  let state = "";
  script.set("What does it need?", async (turn) => {
    state = (await call(turn, "read_background_task", { id })).text;
  });

  await send(chatId, "What does it need?");
  await settled(chatId, 4);
  expect(JSON.parse(state)).toMatchObject({ waitsFor: [{ questions: ["Which weekend?"] }] });
  expect((await answerQuestion(id, "ask-1")).status).toBe(200);
  await settled(chatId, 6);
});

it("does not report a task that the assistant stopped", async () => {
  scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  const { id } = await findTask(chatId, "Trip");
  let result = "";
  script.set("Stop it", async (turn) => {
    result = (await call(turn, "stop_background_task", { id })).text;
  });

  await send(chatId, "Stop it");
  await settled(chatId, 4);
  await send(chatId, "Next");

  await settled(chatId, 6);
  expect(JSON.parse(result)).toMatchObject({ id, state: "stopped" });
  expect(reportsIn(heard)).toStrictEqual([]);
});

it.each([
  ["stopped", () => runEffect(stopAllChats)],
  [
    "crashed",
    async () => {
      await runEffect(stopAllChats);
      await database.db.run(`DELETE FROM assistant_messages WHERE status = 'waiting'`);
      await database.db.run(
        `UPDATE assistant_messages SET status = 'running', error = NULL, error_code = NULL WHERE status = 'failed'`,
      );
    },
  ],
])("tells the chat once that a task was interrupted when the server %s", async (_name, end) => {
  scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  await end();
  await stopServices();
  expect(reportsIn(heard)).toStrictEqual([]);

  await startServer();
  const { messages } = await settled(chatId, 4);
  expect(messages[2]).toMatchObject({
    role: "clanki",
    parts: [{ status: "failed", error: "Clanki was interrupted during this answer." }],
  });

  await stopServices();
  await startServer();
  await send(chatId, "Next");
  await settled(chatId, 6);
  expect(reportsIn(heard)).toHaveLength(1);
});

it("refuses a fifth task, with what to do instead, and still answers the user", async () => {
  let last: { isError: boolean; text: string } | undefined;
  script.set("Too much", async (turn) => {
    for (const title of ["A", "B", "C", "D", "E"]) {
      scriptTask(title);
      last = await startTask(turn, title);
    }
  });

  const chatId = await startChat("Too much");
  await settled(chatId, 2);
  const tasks = await loadTasks(chatId);

  expect(tasks.map(({ title }) => title)).toStrictEqual(["A", "B", "C", "D"]);
  expect(last).toMatchObject({ isError: true });
  expect(last?.text).toMatch(/^Not started: 4 background tasks run already.*Do the work yourself/);
  await send(chatId, "Next");
  await settled(chatId, 4);
});

it("goes on with a task that ended when the assistant sends it a message", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  finish();
  await settled(chatId, 4);
  const { id } = await findTask(chatId, "Trip");
  script.set("Correct it", (turn) =>
    call(turn, "message_background_task", { id, message: "By train" }),
  );
  script.set("By train", ({ onText }) => onText("Result by train"));

  await send(chatId, "Correct it");

  const { messages } = await settled(chatId, 8);
  expect(messages[6]).toMatchObject({ parts: [{ taskId: id, text: "Result by train" }] });
  expect(await load(id)).toMatchObject({
    parentId: chatId,
    messages: [
      { role: "clanki", parts: [{ text: "Brief of Trip" }] },
      { role: "assistant" },
      { role: "clanki", parts: [{ text: "By train" }] },
      { role: "assistant" },
    ],
  });
});

it("updates a task that runs, in its own place, and reports only the new answer", async () => {
  const titles = ["A", "B", "C", "D"];
  for (const title of titles) {
    scriptTask(title);
  }
  const chatId = await startWithTasks(...titles);
  const { id } = await findTask(chatId, "A");
  const results: boolean[] = [];
  script.set("Change it", async (turn) => {
    const args = { id, message: "By train" };
    results.push(
      (await call(turn, "message_background_task", args)).isError,
      (await startTask(turn, "E")).isError,
    );
  });
  let update = "";
  // Before the brief, which the message repeats.
  const others = [...script];
  script.clear();
  script.set("By train", ({ message, onText }) => {
    update = message.text;
    onText("Result by train");
  });
  for (const [text, work] of others) {
    script.set(text, work);
  }

  await send(chatId, "Change it");

  const { messages } = await settled(chatId, 6);
  expect(results).toStrictEqual([false, true]);
  expect(update).toContain("Brief of A");
  expect(messages[4]?.parts).toMatchObject([
    { taskId: id, status: "done", text: "Result by train" },
  ]);
});

/** Pauses the next answer that ends, before it is saved. */
async function holdNextEnd() {
  const { saveAnswer: save } = await vi.importActual<typeof Store>("#/lib/chats/store.ts");
  const reached: PromiseWithResolvers<void> = Promise.withResolvers();
  const pause: PromiseWithResolvers<void> = Promise.withResolvers();
  vi.mocked(saveAnswer).mockImplementationOnce((...given) => {
    reached.resolve();
    return Effect.andThen(
      Effect.promise(() => pause.promise),
      save(...given),
    );
  });
  return { reached: reached.promise, goOn: () => pause.resolve() };
}

/** Sends a message, and waits until the assistant stops or updates the task because of it. */
async function sendForTask(chatId: string, text: string, taskId: string) {
  vi.mocked(listTaskRows).mockClear();
  await send(chatId, text);
  await vi.waitFor(() => expect(listTaskRows).toHaveBeenCalled());
  // The database answers in order, so the call is past its own query then.
  await load(taskId);
}

it("shows the report of a task that ended just before the assistant updates it", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  const { id } = await findTask(chatId, "Trip");
  const busy: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Change it", async (turn) => {
    await call(turn, "message_background_task", { id, message: "By train" });
    await busy.promise;
  });
  const { reached, goOn } = await holdNextEnd();
  finish();
  await reached;

  await sendForTask(chatId, "Change it", id);
  const events = await callApi(chatEventsRoute, "GET", { params: { chatId } });
  // The first event has the chat as it is when the stream begins.
  await events.clone().body?.getReader().read();
  goOn();
  await vi.waitFor(async () => expect((await load(id)).messages).toHaveLength(4));
  busy.resolve();

  expect(await events.text()).toContain("Result of Trip");
});

const createEntity = (id: string, name: string) => ({
  id,
  name: "create_entity",
  args: { name, columns: [{ name: "title", type: "text" }] },
});

it("tells an updated task what ran, and takes back the approval that waited", async () => {
  script.set("Only books", ({ onText }) => onText("Only books then."));
  script.set("Brief of Tables", async ({ gate }) => {
    await gate.run(createEntity("call-1", "books"));
    await gate.run(createEntity("call-2", "films"));
  });
  const chatId = await startWithTasks("Tables");
  const { id } = await waitForState(chatId, "Tables", "waiting");
  const approve = (callId: string) =>
    callApi(toolCallRoute, "POST", {
      params: { chatId: id, callId },
      body: { decision: "approve" },
    });
  await approve("call-1");
  await vi.waitFor(async () => expect(JSON.stringify(await load(id))).toContain("call-2"));
  script.set("Change it", (turn) =>
    call(turn, "message_background_task", { id, message: "Only books" }),
  );

  await send(chatId, "Change it");

  await settled(chatId, 6);
  expect((await approve("call-2")).status).toBe(409);
  expect(heard.find((text) => text.includes("Only books"))).toContain(
    "create_entity: done; create_entity: did not run",
  );
  expect(await runEffect(listEntities())).toMatchObject([{ name: "books" }]);
  expect(reportsIn(heard)).toHaveLength(1);
});

it("lets a task start none itself, and show no card to connect a service", async () => {
  scriptTask("Trip");
  await startWithTasks("Trip");

  const [ofThread, ofTask] = openedWith.mock.calls.map(([names]) => names);
  expect(ofThread).toStrictEqual(expect.arrayContaining(["start_background_task", "offer_server"]));
  expect(ofTask).not.toContain("start_background_task");
  // Its card would be in the task, which the user never has to open.
  expect(ofTask).not.toContain("offer_server");
});

/** An answer that ends once the test says so, or when it is stopped. */
function holdAnswer(message: string) {
  const pause: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set(message, async ({ onText }, signal) => {
    await Promise.race([pause.promise, once(signal, "abort")]);
    onText(`Answer to ${message}`);
  });
  return { finish: () => pause.resolve() };
}
const textsOf = ({ messages }: typeof chatSchema.Type) =>
  messages.map(({ parts }) => parts.map((part) => (part.type === "text" ? part.text : part.type)));

it("is made by the first message, and gets all messages after that", async () => {
  expect(await loadThread()).toBeNull();

  const ids = await Promise.all([startChat("One"), startChat("Two")]);

  expect(new Set(ids).size).toBe(1);
  await vi.waitFor(() => expect(heard.join(",")).toMatch(/One.*Two/s));
  expect(await loadThread()).toMatchObject({ id: ids[0] });
});

it("keeps messages that come during an answer, and answers them together with a report, in order", async () => {
  const task = scriptTask("Trip");
  const { finish } = holdAnswer("Talk on");
  const chatId = await startWithTasks("Trip");
  await send(chatId, "Talk on");

  const sent = await readChat(await send(chatId, "First"));
  expect(sent.messages.at(-1)).toMatchObject({ role: "user", status: "waiting" });
  // Also of the answer that is being written.
  expect(sent.messages.filter(({ createdAt }) => createdAt === undefined)).toStrictEqual([]);
  task.finish();
  await vi.waitFor(async () => expect((await load(chatId)).messages).toHaveLength(6));
  await send(chatId, "Second");
  finish();

  const chat = await settled(chatId, 8);
  expect(textsOf(chat).slice(3)).toStrictEqual([
    ["Answer to Talk on"],
    ["First"],
    ["report"],
    ["Second"],
    ["Ok."],
  ]);
  expect(chat.messages.map(({ status }) => status)).not.toContain("waiting");
  expect(heard.at(-1)).toMatch(/\]\n\nFirst\n\n<task_report>.*<\/task_report>\n\nSecond$/s);
});

it("lets the user take a waiting message back, but not one that the assistant has", async () => {
  const { finish } = holdAnswer("Talk on");
  const chatId = await startChat("Talk on");
  await send(chatId, "Never mind");
  const { messages } = await readChat(await send(chatId, "Stays"));

  expect((await takeBack(chatId, messages.at(-2)?.id)).status).toBe(200);
  expect((await takeBack(chatId, messages[0]?.id)).status).toBe(409);
  finish();

  expect(textsOf(await settled(chatId, 4))).toStrictEqual([
    ["Talk on"],
    ["Answer to Talk on"],
    ["Stays"],
    ["Ok."],
  ]);
  expect(heard.join(",")).not.toContain("Never mind");
});

it("tells whoever follows the answer which messages wait", async () => {
  const { finish } = holdAnswer("Talk on");
  const chatId = await startChat("Talk on");
  const response = await callApi(chatEventsRoute, "GET", { params: { chatId } });
  // The first event has the chat as it is when the stream begins.
  await response.clone().body?.getReader().read();
  const { messages } = await readChat(await send(chatId, "Later"));
  const id = messages.at(-1)?.id;
  await takeBack(chatId, id);
  finish();

  const events = (await response.text())
    .split("\n\n")
    .flatMap((line) => (line.startsWith("data: ") ? [parseEvent(line.slice(6))] : []));
  expect(events.slice(1, 3)).toMatchObject([
    { type: "message-added", message: { id, status: "waiting", parts: [{ text: "Later" }] } },
    { type: "message-removed", id },
  ]);
});

it("holds a message while an approval is open", async () => {
  script.set("Make it", async ({ gate, onText }) => {
    await gate.run(createEntity("call-1", "books"));
    onText("Made.");
  });
  const chatId = await startChat("Make it");
  await vi.waitFor(async () => expect((await loadThread())?.activity).toBe("waiting"));

  await send(chatId, "And then?");
  expect((await load(chatId)).messages.at(-1)).toMatchObject({ status: "waiting" });
  await callApi(toolCallRoute, "POST", {
    params: { chatId, callId: "call-1" },
    body: { decision: "approve" },
  });

  expect(textsOf(await settled(chatId, 4)).slice(2)).toStrictEqual([["And then?"], ["Ok."]]);
});

const DATE = {
  question: "Which weekend?",
  header: "Weekend",
  multiSelect: false,
  options: [{ label: "The first", description: "" }],
};
const FIRST = { choices: ["The first"], text: "" };
const answerQuestion = (chatId: string, id: string, answer = FIRST) =>
  callApi(chatQuestionRoute, "POST", {
    params: { chatId, questionId: id },
    body: { type: "answers", answers: [answer] },
  });
const scriptQuestion = (text: string, id = "ask-1") =>
  script.set(text, async ({ ask }) => {
    await ask(id, [DATE]);
  });
const waitForQuestion = (chatId: string, id = "ask-1") =>
  vi.waitFor(async () =>
    expect((await load(chatId)).messages.at(-1)?.parts).toMatchObject([{ id, state: "waiting" }]),
  );

it("answers a message at once while a question is open, which stays open for later", async () => {
  scriptQuestion("Plan a trip");
  const chatId = await startChat("Plan a trip");
  await waitForQuestion(chatId);

  await send(chatId, "My dog comes too");

  const { messages } = await settled(chatId, 4);
  expect(messages.slice(1)).toMatchObject([
    { status: "done", parts: [{ type: "question", state: "open", reply: null }] },
    { role: "user", status: "done", parts: [{ text: "My dog comes too" }] },
    { status: "done", parts: [{ text: "Ok." }] },
  ]);
  expect(heard.at(-1)).toMatch(/did not answer them[^]*- Which weekend\?[^]*My dog comes too$/);

  await stopServices();
  await startServer();
  expect((await answerQuestion(chatId, "ask-1")).status).toBe(200);

  const { messages: later } = await settled(chatId, 6);
  expect(later[1]?.parts).toMatchObject([
    { state: "answered", reply: { type: "answers", answers: [FIRST] } },
  ]);
  expect(later[4]).toMatchObject({ role: "user" });
  expect(heard.at(-1)).toMatch(/\]\n\nWhich weekend\? \*\*The first\*\*$/);
  expect((await answerQuestion(chatId, "ask-1")).status).toBe(409);
});

it("does not let a question hold a message from before it", async () => {
  const start: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Plan a trip", async ({ ask }) => {
    await start.promise;
    await ask("ask-1", [DATE]);
  });
  const chatId = await startChat("Plan a trip");
  await send(chatId, "In May");
  start.resolve();

  const { messages } = await settled(chatId, 4);
  expect(messages.at(-1)).toMatchObject({ parts: [{ text: "Ok." }] });
});

it("leaves two questions of one answer open, also when it leaves them while the second arrives", async () => {
  const actual = await vi.importActual<typeof Store>("#/lib/chats/store.ts");
  const areLeft: PromiseWithResolvers<void> = Promise.withResolvers();
  vi.mocked(leaveQuestionsOpen).mockImplementationOnce((...args) =>
    Effect.tap(actual.leaveQuestionsOpen(...args), () => Effect.sync(areLeft.resolve)),
  );
  vi.mocked(saveAnswerParts)
    .mockImplementationOnce(actual.saveAnswerParts)
    .mockImplementationOnce((answer) =>
      Effect.tap(
        actual.saveAnswerParts(answer),
        Effect.promise(() => areLeft.promise),
      ),
    );
  const start: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Plan a trip", async ({ ask }) => {
    await start.promise;
    await Promise.all([ask("ask-1", [DATE]), ask("ask-2", [DATE])]);
  });
  const chatId = await startChat("Plan a trip");
  await send(chatId, "In May");
  start.resolve();

  const { messages } = await settled(chatId, 4);
  expect(messages[1]?.parts).toMatchObject([{ state: "open" }, { state: "open" }]);
  expect((await answerQuestion(chatId, "ask-1")).status).toBe(200);
});

it("closes an open question when the user skips it, and when a new one comes", async () => {
  scriptQuestion("Plan a trip");
  scriptQuestion("Plan a party", "ask-2");
  scriptQuestion("Plan a dinner", "ask-3");
  const chatId = await startChat("Plan a trip");
  await waitForQuestion(chatId);
  await send(chatId, "Plan a party");
  await waitForQuestion(chatId, "ask-2");
  const [, trip] = (await load(chatId)).messages;
  expect(trip?.parts).toMatchObject([{ state: "cancelled" }]);

  await send(chatId, "Wait");
  await settled(chatId, 6);
  expect((await answerQuestion(chatId, "ask-2", { choices: [], text: "" })).status).toBe(200);

  const { messages } = await settled(chatId, 6);
  expect(messages[3]?.parts).toMatchObject([{ state: "answered" }]);
});

it("tells whoever follows an answer that an older question was answered", async () => {
  scriptQuestion("Plan a trip");
  const chatId = await startChat("Plan a trip");
  await waitForQuestion(chatId);
  const busy: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Talk on", () => busy.promise);
  await send(chatId, "Talk on");
  await vi.waitFor(async () => expect((await load(chatId)).messages).toHaveLength(4));
  const events = await callApi(chatEventsRoute, "GET", { params: { chatId } });

  await answerQuestion(chatId, "ask-1");
  busy.resolve();

  const chats = (await events.text())
    .split("\n\n")
    .flatMap((line) => (line.startsWith("data: ") ? parseEvent(line.slice("data: ".length)) : []))
    .flatMap((event) => (event.type === "chat" ? event.chat : []));
  expect(chats.map(({ messages }) => messages[1]?.parts)).toMatchObject([
    [{ state: "open" }],
    [{ state: "answered" }],
  ]);
});

it("lets a task go on without an answer, in its own place and without a report", async () => {
  scriptQuestion("Brief of Trip");
  const chatId = await startWithTasks("Trip");
  const { id } = await waitForState(chatId, "Trip", "waiting");
  // Before the brief, which the message repeats.
  const others = [...script];
  script.clear();
  script.set("By train", ({ onText }) => onText("Result by train"));
  for (const [text, work] of others) {
    script.set(text, work);
  }

  await send(id, "By train");

  const { messages } = await settled(chatId, 4);
  expect(messages[2]?.parts).toMatchObject([{ status: "done", text: "Result by train" }]);
  expect(heard.find((text) => text.includes("By train"))).toContain("Brief of Trip");
});

it("answers a waiting message after the server started again", async () => {
  holdAnswer("Talk on");
  const chatId = await startChat("Talk on");
  await send(chatId, "Still there?");
  await runEffect(stopAllChats);
  await stopServices();
  expect(heard).toHaveLength(1);

  await startServer();

  const { messages } = await settled(chatId, 4);
  expect(messages[1]).toMatchObject({ status: "failed", error: { code: "interrupted" } });
  expect(heard.at(-1)).toMatch(/Still there\?$/);
});

it("starts over: stops all work, closes the old thread and keeps the notes", async () => {
  scriptTask("Trip");
  const oldId = await startWithTasks("Trip");
  const { id: taskId } = await findTask(oldId, "Trip");
  script.set("Remember", async (turn, signal) => {
    await call(turn, "save_note", { topic: "language", text: "Dutch" });
    await once(signal, "abort");
  });
  await send(oldId, "Remember");
  await vi.waitFor(async () => expect(await runEffect(listNotes("user-1"))).toHaveLength(1));
  await send(oldId, "Left behind");

  expect((await startOver()).status).toBe(200);

  expect(await loadThread()).toBeNull();
  for (const chatId of [oldId, taskId]) {
    expect((await callApi(chatRoute, "GET", { params: { chatId } })).status).toBe(404);
    expect((await send(chatId, "Hello?")).status).toBe(404);
  }
  const statuses = (await database.db.select().from(chatMessages)).map(({ status }) => status);
  expect(statuses).not.toContain("running");

  const newId = await startChat("Hi again");
  expect(newId).not.toBe(oldId);
  await settled(newId, 2);
  expect(heard.at(-1)).toMatch(/- language: Dutch.*Hi again$/s);
  expect(heard.join(",")).not.toContain("Left behind");
});

/** An automation that is due, and starts a task with this name and the brief that `scriptTask()` knows. */
async function runAutomation(name: string) {
  await runEffect(
    createAutomation("user-1", {
      name,
      modelChoice: { provider: "claude", model: "small" },
      enabled: true,
      definition: {
        version: 1,
        trigger: { type: "schedule", cron: "0 8 * * *", timeZone: "Europe/Amsterdam" },
        steps: [
          { key: "look", type: "start_task", brief: `Brief of ${name} at {{trigger.scheduledAt}}` },
        ],
      },
    }),
  );
  await database.db.update(automations).set({ nextRunAt: new Date(0) });
  await runEffect(JobRunner.use(({ start }) => start));
  await runEffect(Automations.use(({ start }) => start));
}
const waitForRun = (status: string) =>
  vi.waitFor(
    async () => expect(await database.db.select().from(automationRuns)).toMatchObject([{ status }]),
    { timeout: 5000 },
  );

it("starts a task for an automation, which reports to a new thread when there is none", async () => {
  const { finish } = scriptTask("Morning mail");
  await runAutomation("Morning mail");
  await waitForRun("success");

  const chatId = (await loadThread())?.id ?? "";
  const { id } = await findTask(chatId, "Morning mail");
  expect(await load(id)).toMatchObject({ parentId: chatId, model: "small" });
  // Nobody would notice what it does on the web.
  const tools = openedWith.mock.calls[0]?.[0];
  expect(tools).toContain("query_rows");
  expect(tools).not.toContain("read_page");
  expect(tools).not.toContain("open_page");
  finish();

  const { model, messages } = await settled(chatId, 2);
  expect(heard[0]).toMatch(/<brief>[^]*Brief of Morning mail at \d{4}-\d\d-\d\dT/);
  expect(model).toBe("big");
  expect(messages[0]).toMatchObject({
    role: "clanki",
    parts: [{ type: "report", taskId: id, text: "Result of Morning mail" }],
  });
});

it("starts the task of an automation later when four tasks run already", async () => {
  const [first] = ["A", "B", "C", "D"].map((title) => scriptTask(title));
  const chatId = await startWithTasks("A", "B", "C", "D");
  scriptTask("Morning mail");
  await runAutomation("Morning mail");
  await vi.waitFor(async () =>
    expect(await database.db.select().from(jobs)).toContainEqual(
      expect.objectContaining({ type: "automation-run", attempts: 0, lockedBy: null }),
    ),
  );
  await waitForRun("running");
  expect(await loadTasks(chatId)).toHaveLength(4);

  first?.finish();
  await waitForState(chatId, "A", "done");
  await database.db.update(jobs).set({ runAt: new Date(0) });

  await waitForRun("success");
  expect(await findTask(chatId, "Morning mail")).toMatchObject({ state: "running" });
});

const choose = (chatId: string, provider: string, model = `${provider}-model`) =>
  callApi(chatRoute, "PATCH", { params: { chatId }, body: { provider, model } });
const handoversIn = (text: string | undefined) => text?.match(/<handover>/g)?.length ?? 0;

it("moves to another provider with the next message, in a new conversation each time", async () => {
  script.set("Remember", async (turn) => {
    await call(turn, "save_note", { topic: "language", text: "Dutch" });
    turn.onText("Noted.");
  });
  const chatId = await startChat("Remember");
  await settled(chatId, 2);

  await choose(chatId, "grok");
  expect(await load(chatId)).toMatchObject({ provider: "grok", model: "grok-model" });
  expect(sessionsOpened).toHaveLength(1);
  await send(chatId, "Go on");
  await settled(chatId, 4);
  await send(chatId, "And on");
  await settled(chatId, 6);
  await choose(chatId, "claude");
  await send(chatId, "Back again");

  const chat = await settled(chatId, 8);
  expect(sessionsOpened.map(({ provider }) => provider)).toStrictEqual([
    "claude",
    "grok",
    "grok",
    "claude",
  ]);
  expect(new Set(sessionsOpened.map(({ id }) => id)).size).toBe(3);
  expect(heard[1]).toMatch(
    /<notes>[^]*- language: Dutch[^]*<handover>[^]*{"from":"user","text":"Remember"}\n{"from":"tool","name":"save_note",.*"outcome":"done"}\n{"from":"assistant","text":"Noted."}\n<\/handover>\n\nGo on$/,
  );
  expect(heard[2]).toMatch(/^\[Note from Clanki: it is now [^\n]*\]\n\nAnd on$/);
  expect(heard[3]).toMatch(/"text":"And on"}[^]*Back again$/);
  expect(textsOf(chat).filter((texts) => texts.includes("switch"))).toStrictEqual([
    ["switch", "Go on"],
    ["switch", "Back again"],
  ]);
  expect(chat.messages[2]?.parts[0]).toStrictEqual({ type: "switch", to: "Grok" });
});

const BILL = { name: "bill.pdf", mimeType: "application/pdf", data: "aGk=" };

it("refuses a file that the chosen provider cannot read", async () => {
  const chatId = await startChat("Hi");
  await settled(chatId, 2);
  await choose(chatId, "grok");

  const body = { text: "Pay this", files: [BILL] };
  const response = await callApi(chatMessagesRoute, "POST", { params: { chatId }, body });

  expect(response.status).toBe(422);
  expect(JSON.stringify(await response.json())).toContain("Grok cannot read bill.pdf.");
  expect((await load(chatId)).messages).toHaveLength(2);
});

it("tells the next provider about a file that it cannot read, sent before the switch", async () => {
  const busy: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Hi", async ({ onText }) => {
    await busy.promise;
    onText("Hello.");
  });
  const chatId = await startChat("Hi");
  const body = { text: "Pay this", files: [BILL] };
  await callApi(chatMessagesRoute, "POST", { params: { chatId }, body });
  await choose(chatId, "grok");
  busy.resolve();

  await settled(chatId, 4);
  expect(sessionsOpened.at(-1)).toMatchObject({ provider: "grok" });
  expect(heard.at(-1)).toMatch(/files that you cannot read[^\n]*"bill\.pdf"/);
});

it("goes on in the same conversation with another model of the provider", async () => {
  const chatId = await startChat("Hi");
  await settled(chatId, 2);

  // The user can change their mind before they write.
  await choose(chatId, "grok");
  await choose(chatId, "claude", "small");
  await send(chatId, "Go on");

  const chat = await settled(chatId, 4);
  expect(sessionsOpened).toStrictEqual([
    { provider: "claude", model: "big", id: chatId },
    { provider: "claude", model: "small", id: chatId },
  ]);
  expect(heard[1]).toMatch(/^\[Note from Clanki: it is now [^\n]*\]\n\nGo on$/);
  expect(textsOf(chat).flat()).not.toContain("switch");
});

it("hands the chat over again until the new provider finished an answer, also after a restart", async () => {
  const chatId = await startChat("Hi");
  await settled(chatId, 2);
  script.set("First try", () => {
    throw new LimitReached("Grok");
  });
  holdAnswer("Second try");

  await choose(chatId, "grok");
  await send(chatId, "First try");
  await settled(chatId, 4);
  await send(chatId, "Second try");
  await vi.waitFor(() => expect(heard).toHaveLength(3));
  await runEffect(stopAllChats);
  await stopServices();
  await startServer();
  script.clear();
  await send(chatId, "Third try");
  await settled(chatId, 8);
  await send(chatId, "Thanks");

  const chat = await settled(chatId, 10);
  expect(heard.map(handoversIn)).toStrictEqual([0, 1, 1, 1, 0]);
  expect(heard[3]).toMatch(/"First try"}\n{"from":"clanki","text":"This answer was not finished: /);
  expect(
    textsOf(chat)
      .flat()
      .filter((text) => text === "switch"),
  ).toHaveLength(1);
});

it("lets the old provider finish its answer, with an approval, before a waiting message moves", async () => {
  script.set("Make it", async ({ gate, onText }) => {
    await gate.run(createEntity("call-1", "books"));
    onText("Made.");
  });
  const chatId = await startChat("Make it");
  await vi.waitFor(async () => expect((await loadThread())?.activity).toBe("waiting"));
  await send(chatId, "And then?");

  await choose(chatId, "grok");
  expect(sessionsOpened).toHaveLength(1);
  expect(await runEffect(listEntities())).toStrictEqual([]);
  await callApi(toolCallRoute, "POST", {
    params: { chatId, callId: "call-1" },
    body: { decision: "approve" },
  });

  const chat = await settled(chatId, 4);
  expect(textsOf(chat).slice(2)).toStrictEqual([["switch", "And then?"], ["Ok."]]);
  expect(sessionsOpened.at(-1)).toMatchObject({ provider: "grok" });
  expect(heard.at(-1)).toMatch(/"name":"create_entity".*"outcome":"done"}/);
  expect(await runEffect(listEntities())).toHaveLength(1);
});

it("closes an open question when it moves, unless the user answers it with that", async () => {
  scriptQuestion("Plan a trip");
  scriptQuestion("Plan a party", "ask-2");
  const chatId = await startChat("Plan a trip");
  await waitForQuestion(chatId);

  await choose(chatId, "grok");
  await send(chatId, "Something else");
  const { messages } = await settled(chatId, 4);
  expect(messages[1]).toMatchObject({ status: "done", parts: [{ state: "cancelled" }] });
  expect(heard.at(-1)).toMatch(/"question":"Which weekend\?","answer":"not answered"/);
  expect(heard.at(-1)).not.toContain("stay on their screen");
  expect((await answerQuestion(chatId, "ask-1")).status).toBe(409);

  await send(chatId, "Plan a party");
  await waitForQuestion(chatId, "ask-2");
  await send(chatId, "Later");
  await settled(chatId, 8);
  await choose(chatId, "claude");
  expect((await answerQuestion(chatId, "ask-2")).status).toBe(200);

  const later = await settled(chatId, 10);
  expect(later.messages[5]?.parts).toMatchObject([{ state: "answered" }]);
  expect(heard.at(-1)).toMatch(/Which weekend\? \*\*The first\*\*$/);
});

it("leaves tasks where they started, and reports them to the provider that the chat is with", async () => {
  const trip = scriptTask("Trip");
  const party = scriptTask("Party");
  const chatId = await startWithTasks("Trip", "Party");
  const { id: taskId } = await findTask(chatId, "Trip");
  expect((await choose(taskId, "grok")).status).toBe(409);

  await choose(chatId, "grok");
  trip.finish();
  // Nothing moves before the user writes.
  await settled(chatId, 4);
  expect(sessionsOpened.at(-1)).toMatchObject({ provider: "claude" });

  scriptTask("Dinner");
  script.set("Start another", async (turn) => {
    await startTask(turn, "Dinner");
  });
  await send(chatId, "Start another");
  await waitForState(chatId, "Dinner", "running");
  await settled(chatId, 6);
  expect(sessionsOpened.slice(-2)).toMatchObject([{ provider: "grok" }, { provider: "grok" }]);

  party.finish();
  await settled(chatId, 8);
  expect(sessionsOpened.at(-1)).toMatchObject({ provider: "grok" });
  expect(reportsIn(heard).at(-1)).toMatch(/"Party"[^]*Result of Party/);
});

const loadScheduled = async () => readScheduled(await callApi(scheduledTasksRoute, "GET"));
const cancelScheduled = (taskId: string) =>
  callApi(scheduledTaskRoute, "DELETE", { params: { taskId } });

const SUMMER = { time: "2099-07-01T09:00", timeZone: "Europe/Amsterdam" };

/** Lets the thread plan it, and answers with what the tool said. */
async function planTask(title: string, startAt = SUMMER) {
  let result = { isError: true, text: "" };
  script.set(`Plan ${title}`, async (turn) => {
    const args = { title, brief: `Brief of ${title}`, startAt };
    result = await call(turn, "start_background_task", args);
  });
  const chatId = await startChat(`Plan ${title}`);
  await vi.waitFor(async () => expect((await loadThread())?.activity).toBe("idle"));
  return { chatId, result };
}
async function letTimePass() {
  await database.db.update(jobs).set({ runAt: new Date(0) });
  await runEffect(JobRunner.use(({ start }) => start));
}

it("starts a task at its time, on the clock of the user, and shows it until then", async () => {
  const { finish } = scriptTask("Garage");
  const { chatId } = await planTask("Garage");

  const [planned, ...others] = await loadScheduled();
  expect(others).toStrictEqual([]);
  expect(planned).toMatchObject({
    title: "Garage",
    brief: "Brief of Garage",
    startsAt: new Date("2099-07-01T07:00:00Z"),
  });
  expect(await loadTasks(chatId)).toStrictEqual([]);

  await letTimePass();
  const task = await waitForState(chatId, "Garage", "running");
  expect(task).toMatchObject({ id: planned?.id, callId: planned?.callId });
  expect(await loadScheduled()).toStrictEqual([]);
  finish();
  await settled(chatId, 4);
  expect(reportsIn(heard)[0]).toContain("Result of Garage");
});

it.each([
  [{ time: "2020-01-01T09:00", timeZone: "UTC" }, "That time has passed. It is now"],
  [{ time: "2099-01-01T09:00", timeZone: "Mars" }, "There is no time"],
])("refuses to plan a task at %o", async (startAt, message) => {
  const { result } = await planTask("Garage", startAt);

  expect(result).toMatchObject({ isError: true });
  expect(result.text).toContain(message);
  expect(await loadScheduled()).toStrictEqual([]);
});

it("keeps a planned task when the user starts over, and reports to the new thread", async () => {
  scriptTask("Garage").finish();
  const { chatId: oldId } = await planTask("Garage");
  await startOver();
  expect(await loadScheduled()).toMatchObject([{ title: "Garage" }]);
  await runEffect(chooseModelForNewChats({ provider: "claude", model: "small" }));

  await letTimePass();

  await vi.waitFor(async () => expect(await loadThread()).not.toBeNull());
  const newId = (await loadThread())?.id ?? "";
  expect(newId).not.toBe(oldId);
  const { messages } = await settled(newId, 2);
  expect(messages[0]?.parts).toMatchObject([{ type: "report", text: "Result of Garage" }]);
  const { id } = await findTask(newId, "Garage");
  expect(await load(id)).toMatchObject({ model: "small" });
});

it("starts a planned task once when the server stopped just after it started", async () => {
  scriptTask("Garage");
  const { chatId } = await planTask("Garage");
  const loadJobs = () => database.db.select().from(jobs).where(eq(jobs.type, "scheduled-task"));
  const planned = await loadJobs();
  await letTimePass();
  await waitForState(chatId, "Garage", "running");
  await vi.waitFor(async () => expect(await loadJobs()).toStrictEqual([]));
  await stopServices();
  await startServer();
  await database.db.insert(jobs).values(planned);

  await letTimePass();

  await vi.waitFor(async () => expect(await loadJobs()).toStrictEqual([]));
  expect(await loadTasks(chatId)).toHaveLength(1);
});

it("lets the user or the assistant cancel a planned task", async () => {
  await planTask("Garage");
  const { chatId } = await planTask("Dentist");
  const [garage, dentist] = await loadScheduled();
  expect((await cancelScheduled(garage?.id ?? "")).status).toBe(200);
  expect((await cancelScheduled(garage?.id ?? "")).status).toBe(404);

  const results: unknown[] = [];
  script.set("Forget it", async (turn) => {
    for (const name of ["list_background_tasks", "stop_background_task", "list_background_tasks"]) {
      results.push(JSON.parse((await call(turn, name, { id: dentist?.id })).text));
    }
  });
  await send(chatId, "Forget it");
  await settled(chatId, 6);

  expect(results).toMatchObject([
    [{ id: dentist?.id, title: "Dentist", state: "scheduled" }],
    { id: dentist?.id, state: "cancelled" },
    [],
  ]);
  expect(await loadScheduled()).toStrictEqual([]);
});

it("can plan a task while four others run", async () => {
  const titles = ["A", "B", "C", "D"];
  for (const title of titles) {
    scriptTask(title);
  }
  await startWithTasks(...titles);

  const { result } = await planTask("Garage");

  expect(result).toMatchObject({ isError: false });
});

const RESETS_AT = new Date("2099-07-01T07:00:00Z");
const listRetries = () => database.db.select().from(jobs).where(eq(jobs.type, "task-retry"));

/** Starts a task that reaches the limit, and does this from its second try on. */
async function startLimitedTask(retry: Work, limit = new LimitReached("Claude", RESETS_AT)) {
  let tries = 0;
  script.set("Brief of Garage", async (turn, signal) => {
    tries += 1;
    if (tries === 1) {
      throw limit;
    }
    await retry(turn, signal);
  });
  script.set("Start it", (turn) => startTask(turn, "Garage"));
  const chatId = await startChat("Start it");
  await settled(chatId, 4);
  const { id: taskId } = await findTask(chatId, "Garage");
  return { chatId, taskId, countTries: () => tries };
}

it("goes on with a task by itself when the usage limit has reset", async () => {
  const { chatId, taskId } = await startLimitedTask(({ onText }) => onText("They replied."));

  const limited = (await load(taskId)).messages.at(-1);
  expect(limited).toMatchObject({ status: "failed", error: { resetsAt: RESETS_AT } });
  expect(limited?.error?.message).toContain("tries once more");
  const [retry, ...others] = await listRetries();
  expect(others).toStrictEqual([]);
  expect(retry?.runAt.getTime()).toBeGreaterThan(RESETS_AT.getTime());

  await letTimePass();
  await settled(chatId, 6);
  expect(await findTask(chatId, "Garage")).toMatchObject({ id: taskId, state: "done" });
  expect(reportsIn(heard).at(-1)).toContain("They replied.");
});

it("does not retry a task that the assistant stops just as it reaches the limit", async () => {
  const limit: PromiseWithResolvers<void> = Promise.withResolvers();
  script.set("Brief of Garage", async () => {
    await limit.promise;
    throw new LimitReached("Claude", RESETS_AT);
  });
  const chatId = await startWithTasks("Garage");
  const { id } = await findTask(chatId, "Garage");
  script.set("Stop it", (turn) => call(turn, "stop_background_task", { id }));
  const { reached, goOn } = await holdNextEnd();
  limit.resolve();
  await reached;

  await sendForTask(chatId, "Stop it", id);
  goOn();

  await settled(chatId, 4);
  expect(await listRetries()).toStrictEqual([]);
});

it("does not try a third time when the limit is reached again", async () => {
  const { chatId, taskId, countTries } = await startLimitedTask(() => {
    throw new LimitReached("Claude", RESETS_AT);
  });

  await letTimePass();
  await settled(chatId, 6);
  expect(countTries()).toBe(2);
  expect((await load(taskId)).messages.at(-1)?.error?.message).not.toContain("tries once more");
  await vi.waitFor(async () => expect(await listRetries()).toStrictEqual([]));
});

it("does not retry when nobody knows when the limit resets", async () => {
  const { chatId } = await startLimitedTask(() => {}, new LimitReached("Grok"));

  expect(await findTask(chatId, "Garage")).toMatchObject({ state: "failed" });
  expect(await listRetries()).toStrictEqual([]);
});

it.each<[string, (chatId: string, taskId: string) => Promise<unknown>, number]>([
  [
    "the thread stopped it",
    async (chatId, taskId) => {
      script.set("Leave it", (turn) => call(turn, "stop_background_task", { id: taskId }));
      await send(chatId, "Leave it");
      await settled(chatId, 6);
    },
    1,
  ],
  ["the user started a new thread", startOver, 1],
  [
    "the user went on with it",
    async (_chatId, taskId) => {
      await send(taskId, "Try now");
      await settled(taskId, 4);
    },
    2,
  ],
])("does not retry a task after %s", async (_name, act, tries) => {
  const { chatId, taskId, countTries } = await startLimitedTask(({ onText }) => onText("Done."));

  await act(chatId, taskId);
  await letTimePass();

  await vi.waitFor(async () => expect(await listRetries()).toStrictEqual([]));
  expect(countTries()).toBe(tries);
});
