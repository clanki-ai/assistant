import { once } from "node:events";

import { type Turn, createScriptedProvider } from "@clanki/providers/testing";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { taskSchema } from "@clanki/contracts/chats/tasks";
import { chatSchema, chatSummarySchema } from "@clanki/contracts/chats/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { jobs, sessions } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { listEntities } from "@clanki/ontology/entities";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { startDeliveringReports, stopAllChats } from "#/lib/chats/turns.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

import { chatsRoute } from "./chats.ts";
import { chatRoute } from "./chats/$chatId.ts";
import { chatMessagesRoute } from "./chats/$chatId/messages.ts";
import { chatStopRoute } from "./chats/$chatId/stop.ts";
import { chatTasksRoute } from "./chats/$chatId/tasks.ts";
import { toolCallRoute } from "./chats/$chatId/tool-calls/$callId.ts";

type Work = (turn: Turn, signal: AbortSignal) => unknown;
/** What the assistant does with a message that has this text. It answers "Ok." to any other. */
const script = new Map<string, Work>();
const heard: string[] = [];
const deletedAtVendor = vi.fn<(id: string) => void>();
const openedWith = vi.fn<(toolNames: string[]) => void>();

vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: async (turn, signal) => {
      const { text } = turn.message;
      heard.push(text);
      const work = [...script].find(([part]) => text.includes(part))?.[1];
      if (work) {
        await work(turn, signal);
      } else {
        turn.onText("Ok.");
      }
    },
  });
  const { openSession } = provider;
  provider.openSession = (options) => {
    openedWith(options.tools.map(({ name }) => name));
    return openSession(options);
  };
  provider.deleteSession = (id) => Effect.sync(() => deletedAtVendor(id));
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("@clanki/db/changes"), { spy: true });
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed({ ...testSession, userId: "user-1" }),
}));
setUpTestHome();
const database = setUpTestDatabase();

/** As `startRuntime()` does it, after a crash or a normal stop. */
async function startServer() {
  await runEffect(endInterruptedAnswers());
  await runEffect(startDeliveringReports);
}

beforeEach(async () => {
  await createTestUser(database.db);
  await database.db.insert(sessions).values({ ...testSession, secretHash: "" });
  script.clear();
  heard.length = 0;
  deletedAtVendor.mockReset();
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
const readTasks = dataOf(Schema.Array(taskSchema));
const readChats = dataOf(Schema.Array(chatSummarySchema));

const startChat = async (text: string) =>
  (await readChat(await callApi(chatsRoute, "POST", { body: { text, images: [] } }))).id;
const send = (chatId: string, text: string) =>
  callApi(chatMessagesRoute, "POST", { params: { chatId }, body: { text } });
const stop = (chatId: string) => callApi(chatStopRoute, "POST", { params: { chatId } });
const load = async (chatId: string) =>
  readChat(await callApi(chatRoute, "GET", { params: { chatId } }));
const listChats = async () => readChats(await callApi(chatsRoute, "GET"));
const loadTasks = async (chatId: string) =>
  readTasks(await callApi(chatTasksRoute, "GET", { params: { chatId } }));

/** Waits until nothing runs in it, and it has this many messages. */
const settled = (chatId: string, count: number) =>
  vi.waitFor(async () => {
    const chat = await load(chatId);
    expect(chat.messages).toHaveLength(count);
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

  const { messages } = await settled(chatId, 6);
  expect(messages.slice(3)).toMatchObject([
    { role: "assistant", parts: [{ text: "Sure." }] },
    {
      role: "clanki",
      parts: [
        { title: "First", status: "done", text: "Result of First" },
        { title: "Second", status: "done", text: "Result of Second" },
      ],
    },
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
    { type: "notification", payload: JSON.stringify({ chatId, about: "answer" }) },
  ]);
});

it("shows that a task needs the user, who approves in the task, and tells open apps", async () => {
  script.set("Brief of Books", async (turn) => {
    const columns = [{ name: "title", type: "text" }];
    await turn.gate.run({ id: "call-1", name: "create_entity", args: { name: "books", columns } });
    turn.onText("The table is there.");
  });
  const chatId = await startWithTasks("Books");
  const task = await waitForState(chatId, "Books", "waiting");
  const countChanges = () =>
    vi.mocked(announce).mock.calls.filter(([changed]) => changed.includes(topics.tasks(chatId)))
      .length;
  await vi.waitFor(() => expect(countChanges()).toBe(2));
  expect(await runEffect(listEntities())).toStrictEqual([]);

  await callApi(toolCallRoute, "POST", {
    params: { chatId: task.id, callId: "call-1" },
    body: { approved: true },
  });

  await settled(chatId, 4);
  expect(countChanges()).toBe(4);
  expect(await runEffect(listEntities())).toMatchObject([{ name: "books" }]);
  expect(reportsIn(heard)[0]).toContain("The table is there.");
});

it("tells the chat that the user stopped a task", async () => {
  scriptTask("Trip");
  const chatId = await startWithTasks("Trip");

  await stop((await findTask(chatId, "Trip")).id);

  const { messages } = await settled(chatId, 4);
  expect(await findTask(chatId, "Trip")).toMatchObject({ state: "stopped" });
  expect(messages[2]).toMatchObject({ role: "clanki", parts: [{ status: "stopped" }] });
});

it("does not report a task that the assistant itself stopped", async () => {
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
      await database.db.run(
        `UPDATE assistant_messages SET status = 'running', error = NULL, error_code = NULL, is_report_due = 0 WHERE status = 'failed'`,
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

it("refuses a task without room, with what to do instead", async () => {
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
  expect(last?.text).toMatch(/^Not started: 5 answers run already.*Do the work yourself/);
});

it("holds a report until there is room to answer it", async () => {
  await stopServices();
  const chatIds: string[] = [];
  for (const title of ["A", "B", "C", "D", "E", "F"]) {
    scriptTask(title).finish();
    const chatId = await startWithTasks(title);
    await waitForState(chatId, title, "done");
    chatIds.push(chatId);
  }
  const pauses: Array<() => void> = [];
  script.set("<task_report>", ({ onText }) => {
    const pause: PromiseWithResolvers<void> = Promise.withResolvers();
    pauses.push(() => pause.resolve());
    return pause.promise.then(() => onText("Read."));
  });

  await startServer();
  await vi.waitFor(() => expect(pauses).toHaveLength(5));
  expect((await load(chatIds[5] ?? "")).messages).toHaveLength(2);
  pauses[0]?.();
  await vi.waitFor(() => expect(pauses).toHaveLength(6));
  for (const resume of pauses) {
    resume();
  }

  await Promise.all(chatIds.map((chatId) => settled(chatId, 4)));
  expect(reportsIn(heard)).toHaveLength(6);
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
    parent: { id: chatId, title: "Start them" },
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
    callApi(toolCallRoute, "POST", { params: { chatId: id, callId }, body: { approved: true } });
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

it("lists a task after its chat while it works, and lets it start none itself", async () => {
  const { finish } = scriptTask("Trip");
  const chatId = await startWithTasks("Trip");

  expect(await listChats()).toMatchObject([
    { id: chatId, task: null },
    { title: "Trip", task: { parentId: chatId, state: "running" } },
  ]);
  finish();
  await settled(chatId, 4);
  expect(await listChats()).toMatchObject([{ id: chatId }]);
  const [ofChat, ofTask] = openedWith.mock.calls.map(([names]) => names);
  expect(ofChat?.filter((name) => !ofTask?.includes(name))).toStrictEqual([
    "start_background_task",
    "list_background_tasks",
    "read_background_task",
    "message_background_task",
    "stop_background_task",
  ]);
});

it("deletes the tasks of a chat with it, also while they run", async () => {
  scriptTask("Trip");
  const chatId = await startWithTasks("Trip");
  const { id } = await findTask(chatId, "Trip");

  expect((await callApi(chatRoute, "DELETE", { params: { chatId } })).status).toBe(200);

  expect(deletedAtVendor.mock.calls).toStrictEqual([[id], [chatId]]);
  expect((await callApi(chatRoute, "GET", { params: { chatId: id } })).status).toBe(404);
});
