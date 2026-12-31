import { type Turn, createScriptedProvider } from "@clanki/providers/testing";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { chatTasksApi } from "@clanki/contracts/api/endpoints";
import type { Target } from "@clanki/contracts/chats/browse";
import { chatSchema } from "@clanki/contracts/chats/types";
import { chatToolCalls } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import type { Browsers } from "@clanki/vm/browser";
import { PageChanged } from "@clanki/vm/errors";
import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

const SHOP = "https://shop.example/form";
const BANK = "https://bank.example/";

/** By the key of a browser, the address of its page. */
const pages = new Map<string, string>();
const actions: string[] = [];
const seen = { label: "Name", role: "textbox", isBusy: false };

const readPage = (key: string) =>
  Effect.suspend(() => {
    const address = pages.get(key);
    return address
      ? Effect.succeed({ address, title: "", text: "https://shop.example/typed", isCutOff: false })
      : Effect.fail(new PageChanged("No page is open any more."));
  });
const inspect = (key: string, element: number) =>
  Effect.map(readPage(key), ({ address }): Target => ({
    browser: key,
    element,
    address,
    host: new URL(address).host,
    role: seen.role,
    label: seen.label,
    nearby: [],
  }));
const act = (key: string, targets: readonly Target[], action: string) =>
  Effect.gen(function* () {
    for (const target of targets) {
      if ((yield* inspect(key, target.element)).label !== target.label) {
        return yield* Effect.fail(new PageChanged("The page changed."));
      }
    }
    actions.push(action);
    return { ...(yield* readPage(key)), hasChanged: true };
  });

const browsers: Browsers["Service"] = {
  open: (key, address) =>
    Effect.suspend(() => {
      if (seen.isBusy) {
        return Effect.never;
      }
      pages.set(key, address);
      return readPage(key);
    }),
  look: readPage,
  inspect,
  click: (key, target) => act(key, [target], `click ${target.element}`),
  fill: (key, fields) =>
    act(
      key,
      fields.map(({ target }) => target),
      `fill ${fields.map(({ target, value }) => `${target.element}=${value}`).join(" ")}`,
    ),
  press: (key, target, name) => act(key, [target], `press ${name} in ${target.element}`),
  close: (key) => Effect.sync(() => pages.delete(key)),
};

vi.mock(import("@clanki/vm/browser"), async (importOriginal) => {
  const original = await importOriginal();
  vi.spyOn(original.Browsers, "layer").mockImplementation(() =>
    Layer.sync(original.Browsers, () => browsers),
  );
  return original;
});

type Work = (turn: Turn) => Promise<unknown>;
/** What the AI does with a message that has this text. */
const script = new Map<string, Work>();
vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: async (turn) => {
      await [...script].find(([part]) => turn.message.text.includes(part))?.[1](turn);
    },
  });
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed({ ...testSession, kind: "desktop" as const }),
}));
setUpTestHome();
const database = setUpTestDatabase();
const app = createApp(routes);

beforeEach(async () => {
  pages.clear();
  script.clear();
  actions.length = 0;
  Object.assign(seen, { label: "Name", role: "textbox", isBusy: false });
  await createTestUser(database.db);
  await runEffect(chooseModelForNewChats({ provider: "claude", model: "big" }));
});
afterEach(stopServices);

async function ask<T>(schema: Schema.Decoder<T>, method: string, path: string, body?: unknown) {
  const init = body === undefined ? { method } : { method, body: JSON.stringify(body) };
  const response = await app(new Request(`http://127.0.0.1:3000${path}`, init));
  return Schema.decodeUnknownSync(Schema.Struct({ data: schema }))(await response?.json()).data;
}

const loadTasks = (id: string) =>
  ask(chatTasksApi.endpoints.GET.data, "GET", `/api/chats/${id}/tasks`);

const startChat = async (text: string) =>
  (await ask(chatSchema, "POST", "/api/thread", { text })).id;
type Card = { chatId: string; input: unknown };

/** As the AI calls a tool, and with what the user says to its card when there is one. */
async function call(
  { gate }: Turn,
  name: string,
  args: unknown,
  { says = "approve", whileAsked }: { says?: "approve" | "deny"; whileAsked?: () => void } = {},
) {
  const id = crypto.randomUUID();
  const running = gate.run({ id, name, args });
  let isDone = false;
  void running.finally(() => {
    isDone = true;
  });
  const card = await vi.waitFor(async (): Promise<Card | null> => {
    const row = await loadCall(id);
    expect(isDone || row?.state === "waiting").toBe(true);
    return row?.state === "waiting" ? { chatId: row.chatId, input: JSON.parse(row.input) } : null;
  });
  if (card) {
    whileAsked?.();
    const path = `/api/chats/${card.chatId}/tool-calls/${id}`;
    await ask(Schema.Unknown, "POST", path, { decision: says });
  }
  return { ...(await running), hasAsked: card !== null, card: card?.input };
}

const startTask = (turn: Turn, brief: string) =>
  call(turn, "start_background_task", { title: "A task", brief });

/** Lets the AI do this in a background task of a new chat, and fails when it failed. */
async function inTask(work: Work) {
  const outcome: PromiseWithResolvers<unknown> = Promise.withResolvers();
  script.set("Do it", (turn) => startTask(turn, "The work"));
  script.set("The work", async (turn) => outcome.resolve(await Promise.allSettled([work(turn)])));
  const id = await startChat(`Do it on ${SHOP} or ${BANK}`);
  expect(await outcome.promise).toMatchObject([{ status: "fulfilled" }]);
  await vi.waitFor(async () => expect(await loadTasks(id)).toMatchObject([{ state: "done" }]));
}

it("asks to open only an address that the AI wrote, also when a page showed it", async () => {
  await inTask(async (turn) => {
    const changed = `${SHOP}?note=secret`;
    expect(await call(turn, "open_page", { address: SHOP })).toMatchObject({ hasAsked: false });
    expect(await call(turn, "open_page", { address: changed })).toMatchObject({ hasAsked: true });
    expect(await call(turn, "open_page", { address: changed })).toMatchObject({ hasAsked: false });
    // The text of the page has this one, which can be what the AI typed there.
    const typed = await call(turn, "open_page", { address: "https://shop.example/typed" });
    expect(typed).toMatchObject({ hasAsked: true });
  });
});

it("asks for all that it types, and once for each website before it clicks", async () => {
  await inTask(async (turn) => {
    const use = async (name: string, args: unknown, says?: "approve" | "deny") =>
      (await call(turn, name, args, says && { says })).hasAsked;
    await use("open_page", { address: SHOP });
    expect(await use("look_at_page", {})).toBe(false);
    expect(await use("click", { element: 1 }, "deny")).toBe(true);
    expect(await use("click", { element: 1 })).toBe(true);
    expect(await use("click", { element: 2 })).toBe(false);
    expect(await use("press_key", { element: 2, key: "Enter" })).toBe(false);

    await use("open_page", { address: BANK });
    const fields = [
      { element: 3, value: "Ann" },
      { element: 4, value: "Delft" },
    ];
    expect(await use("fill", { fields }, "deny")).toBe(true);
    expect(await use("press_key", { element: 4, key: "Enter" }, "deny")).toBe(true);
    expect(await use("fill", { fields })).toBe(true);
    expect(await use("fill", { fields })).toBe(true);
    expect(await use("click", { element: 5 })).toBe(false);
  });
  const filled = "fill 3=Ann 4=Delft";
  expect(actions).toStrictEqual([
    "click 1",
    "click 2",
    "press Enter in 2",
    filled,
    filled,
    "click 5",
  ]);
});

it("takes an approved address as the approval of its website, but not of the next address there", async () => {
  await inTask(async (turn) => {
    const use = async (name: string, args: unknown) => (await call(turn, name, args)).hasAsked;
    expect(await use("open_page", { address: "https://www.shop.example/a" })).toBe(true);
    // The website sends its visitors on to this one.
    await use("open_page", { address: SHOP });
    expect(await use("click", { element: 1 })).toBe(false);
    expect(await use("open_page", { address: `${SHOP}?note=secret` })).toBe(true);
    expect(await use("fill", { fields: [{ element: 3, value: "Ann" }] })).toBe(true);
  });
});

it("always asks on a page without a website", async () => {
  await inTask(async (turn) => {
    await call(turn, "open_page", { address: SHOP });
    for (const [key] of pages) {
      pages.set(key, "about:blank");
    }
    expect(await call(turn, "click", { element: 1 })).toMatchObject({ hasAsked: true });
    expect(await call(turn, "click", { element: 1 })).toMatchObject({ hasAsked: true });
  });
});

it("shows what the elements are, and does nothing when they changed before the approval", async () => {
  await inTask(async (turn) => {
    await call(turn, "open_page", { address: SHOP });
    const filled = await call(
      turn,
      "fill",
      { fields: [{ element: 3, value: "Ann" }] },
      {
        whileAsked: () => {
          seen.label = "Password";
        },
      },
    );
    const target = { element: 3, host: "shop.example", label: "Name" };
    expect(filled.card).toMatchObject({ fields: [{ target, value: "Ann" }] });
    expect(filled).toMatchObject({ isError: true, text: "The page changed." });
  });
  expect(actions).toStrictEqual([]);
});

it("does not ask to type in a checkbox, which cannot work", async () => {
  seen.role = "checkbox";
  await inTask(async (turn) => {
    await call(turn, "open_page", { address: SHOP });
    const fields = [{ element: 3, value: "on" }];
    expect(await call(turn, "fill", { fields })).toMatchObject({ hasAsked: false, isError: true });
  });
});

it("gives each task a browser and approvals of its own, and closes it after that", async () => {
  const tasks = ["First", "Second"].map((name) => {
    const ready = Promise.withResolvers<undefined>();
    const end = Promise.withResolvers<undefined>();
    const result: { hadPage?: boolean; hasAsked?: boolean } = {};
    script.set(`${name} lookup`, async (turn) => {
      const before = await call(turn, "look_at_page", { key: "chat", chatId: "chat" });
      await call(turn, "open_page", { address: SHOP });
      const { hasAsked } = await call(turn, "click", { element: 1 });
      Object.assign(result, { hadPage: !before.isError, hasAsked });
      ready.resolve(undefined);
      await end.promise;
    });
    return { name, ready, end, result };
  });
  script.set("Do both", async (turn) => {
    for (const { name, ready } of tasks) {
      await startTask(turn, `${name} lookup`);
      await ready.promise;
    }
  });
  const chatId = await startChat(`Do both on ${SHOP}`);
  await Promise.all(tasks.map(({ ready }) => ready.promise));

  expect(tasks.map(({ result }) => result)).toStrictEqual([
    { hadPage: false, hasAsked: true },
    { hadPage: false, hasAsked: true },
  ]);
  const ids = (await loadTasks(chatId)).map(({ id }) => id);
  expect([...pages.keys()].toSorted()).toStrictEqual(ids.toSorted());
  for (const { end } of tasks) {
    end.resolve(undefined);
  }
  await vi.waitFor(() => expect(pages.size).toBe(0));
});

it("leaves websites to background tasks, so that the user can go on talking", async () => {
  let outcome: unknown;
  script.set("Look at it", async ({ gate }) => {
    outcome = await gate
      .run({ id: "open", name: "open_page", args: { address: SHOP } })
      .catch(() => "refused");
  });
  await startChat(`Look at it: ${SHOP}`);
  await vi.waitFor(() => expect(outcome).toBe("refused"));
  expect(pages.size).toBe(0);
});

const loadCall = async (id: string) =>
  (await database.db.select().from(chatToolCalls).where(eq(chatToolCalls.callId, id)))[0];

it("stops waiting for a browser when the user stops the answer", async () => {
  seen.isBusy = true;
  let result: unknown;
  script.set("Look it up", async ({ gate }) => {
    result = await gate.run({ id: "open", name: "look_at_page", args: {} });
    await gate.run({ id: "wait", name: "open_page", args: { address: SHOP } });
  });
  script.set("Start", (turn) => startTask(turn, "Look it up"));
  const id = await startChat(`Start on ${SHOP}`);
  await vi.waitFor(async () => expect((await loadCall("wait"))?.state).toBe("running"));
  const [task] = await loadTasks(id);
  await ask(Schema.Unknown, "DELETE", "/api/thread");
  expect(result).toMatchObject({ isError: true });
  expect(await loadCall("wait")).toMatchObject({
    chatId: task?.id,
    state: "failed",
    result: "The page was not opened, because the answer was stopped.",
  });
});
