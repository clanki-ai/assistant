import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Schema from "effect/Schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { apiSuccessSchema } from "@clanki/contracts/api/schemas";
import { appSummarySchema } from "@clanki/contracts/apps/types";
import { inviteNeedSchema, inviteSchema, spaceSchema } from "@clanki/contracts/spaces/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";
import * as Effect from "effect/Effect";

import { deleteApp, writeApp } from "#/lib/apps.ts";
import { deleteUnusedLinks, listSessions } from "#/lib/auth/index.ts";
import { saveConnect } from "#/lib/connect/devices.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { answerDevice } from "#/server.ts";
import { setUpTestHome } from "#/test/home.ts";
import { openTestSession } from "#/test/open-session.ts";

vi.mock(import("#/lib/runtime.ts"), () => ({
  startRuntime: () => Promise.resolve(),
  stopRuntime: () => Promise.resolve(),
}));
setUpTestHome();
const database = setUpTestDatabase();

let owner = "";
const getApps = () => join(process.env.CLANKI_HOME ?? "", "apps");
const DAY_MS = 24 * 60 * 60_000;

/** As through Connect, which is how a guest gets here. */
const send = (token: string, name: string, body?: unknown) => {
  const [method = "", path = ""] = name.split(" ");
  return answerDevice(
    new Request(`https://connect.invalid${path}`, {
      method,
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    "device",
  );
};

async function read<T>(answer: Promise<Response>, schema: Schema.Codec<T, unknown>): Promise<T> {
  return Schema.decodeUnknownSync(apiSuccessSchema(schema))(await (await answer).json()).data;
}

const addRow = (entity: string, title: string) =>
  runEffect(
    Effect.provideService(insertRows(entity, [{ title }]), RowSource, {
      type: "api",
      userId: "user-1",
    }),
  );

const saveApp = (name: string, tables: string[]) =>
  runEffect(writeApp({ action: "create", name, brief: name, tables }, `<p>${name}</p>`, null));

/** The owner approves another list of tables for it. */
const changeTables = (name: string, tables: string[]) =>
  runEffect(
    writeApp(
      { action: "change", name, brief: "Other data", tables },
      `<p>${name}</p>`,
      `<p>${name}</p>`,
    ),
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  mkdirSync(getApps(), { recursive: true });
  await createTestUser(database.db);
  owner = await runEffect(openTestSession("app"));
  await runEffect(saveConnect(true));
  for (const name of ["chore", "salary"]) {
    const columns = [{ name: "title", type: "text", required: false }] as const;
    await runEffect(createEntity({ name, columns }));
    await addRow(name, `My ${name}`);
    await saveApp(`${name}s`, [name]);
  }
});
afterEach(async () => {
  await stopServices();
  rmSync(getApps(), { recursive: true, force: true });
  vi.useRealTimers();
});

const askForApp = (token: string, sql: string, app: string) =>
  send(token, "POST /api/app-query", { sql, app });

/** Has the table `chore` and the app `chores`, but not `salary` and `salarys`. */
async function createSpace(name = "Home") {
  const { id } = await read(send(owner, "POST /api/spaces", { name }), spaceSchema);
  await send(owner, `PUT /api/spaces/${id}/tables/chore`);
  await send(owner, `PUT /api/spaces/${id}/apps/chores`);
  return id;
}

const invite = (space: string) =>
  read(send(owner, `POST /api/spaces/${space}/members`, { name: "Bo" }), inviteSchema);

const redeem = (href: string) => {
  const [, id, secret] = new URL(href).hash.slice(1).split(".");
  return send("", "POST /api/session", { link: `${id}.${secret}`, app: "iPhone" });
};

async function enter(href: string) {
  return (await read(redeem(href), Schema.Struct({ token: Schema.String }))).token;
}

const listSpaces = () => read(send(owner, "GET /api/spaces"), Schema.Array(spaceSchema));

it("shows a guest the tables and apps of their space, and nothing else", async () => {
  const space = await createSpace();
  const { href } = await invite(space);
  expect(new URL(href).searchParams.get("space")).toBe("Home");
  const guest = await enter(href);

  expect(await (await send(guest, "GET /api/session")).json()).toMatchObject({
    data: { kind: "app", guest: { name: "Bo", space: "Home" } },
  });
  // Without the number of the last change, which also counts what they may not see.
  expect(await (await send(guest, "GET /api/apps")).json()).toStrictEqual({
    data: [expect.objectContaining({ slug: "chores", tables: [] })],
  });
  expect(await (await send(guest, "GET /api/entities")).json()).toStrictEqual({
    data: [expect.objectContaining({ name: "chore" })],
  });
  expect(await (await send(guest, "GET /api/entities/chore/rows")).json()).toStrictEqual({
    data: [{ id: 1, title: "My chore" }],
  });
  expect(await (await send(guest, "GET /api/apps/chores")).json()).toMatchObject({
    data: { slug: "chores", tables: [] },
  });

  const compare = async (path: (name: string) => string, hidden: string) => {
    const [secret, missing] = [send(guest, path(hidden)), send(guest, path("nope"))];
    expect((await secret).status).toBe(404);
    expect((await (await secret).text()).replaceAll(hidden, "nope")).toBe(
      await (await missing).text(),
    );
  };
  await compare((name) => `GET /api/entities/${name}/rows`, "salary");
  await compare((name) => `GET /api/apps/${name}`, "salarys");
});

it("does not tell a guest whether a table outside their space exists", async () => {
  const guest = await enter((await invite(await createSpace())).href);
  // What the app may read for the owner does not widen the space.
  await changeTables("chores", ["chore", "salary"]);
  const ask = async (sql: string) => {
    const answer = await askForApp(guest, sql, "chores");
    return `${answer.status} ${await answer.text()}`;
  };

  expect(await ask("SELECT title FROM entity_chore")).toContain("My chore");
  const refusals = await Promise.all(
    ["title FROM entity_salary", "nope FROM entity_salary", "title FROM entity_nope"].map((rest) =>
      ask(`SELECT ${rest}`),
    ),
  );
  expect(refusals[0]).toMatch(/^400 /);
  expect(new Set(refusals).size).toBe(1);
});

it("invites someone once, for 24 hours", async () => {
  const space = await createSpace();
  const { href } = await invite(space);
  vi.setSystemTime(Date.now() + DAY_MS - 1);
  // The server can start again before they open it.
  await runEffect(deleteUnusedLinks);
  expect((await redeem(href)).status).toBe(200);
  expect((await redeem(href)).status).toBe(401);

  const late = await invite(space);
  vi.setSystemTime(Date.now() + DAY_MS);
  expect((await redeem(late.href)).status).toBe(401);
  expect((await listSpaces())[0]?.members[1]).toMatchObject({
    lastUsedAt: null,
    invitedUntil: null,
  });

  const again = () =>
    read(send(owner, `POST /api/spaces/${space}/members/${late.member.id}/invite`), inviteSchema);
  const [replaced, current] = [await again(), await again()];
  expect((await redeem(replaced.href)).status).toBe(401);
  expect((await redeem(current.href)).status).toBe(200);
});

it("adds nobody while Connect is off", async () => {
  const space = await createSpace();
  const getNeed = () => read(send(owner, "GET /api/invite-need"), inviteNeedSchema);
  expect(await getNeed()).toBeNull();
  await runEffect(saveConnect(false));
  expect(await getNeed()).toBe("turn-on-connect");
  const answer = await send(owner, `POST /api/spaces/${space}/members`, { name: "Bo" });
  expect(answer.status).toBe(409);
  expect(await answer.text()).toContain("Turn on Connect first");
  expect((await listSpaces())[0]?.members).toStrictEqual([]);
});

it("ends the sessions and links of a member who is removed, and of a space that is deleted", async () => {
  const space = await createSpace();
  const removed = await invite(space);
  const guest = await enter(removed.href);
  const other = await enter((await invite(space)).href);
  const waiting = await invite(space);
  const changes = await send(guest, "GET /api/changes");

  await send(owner, `DELETE /api/spaces/${space}/members/${removed.member.id}`);
  expect((await send(guest, "GET /api/apps")).status).toBe(401);
  // It ends, or this would wait for ever.
  await changes.text();
  expect((await send(other, "GET /api/apps")).status).toBe(200);

  const changesOfOther = await send(other, "GET /api/changes");
  await send(owner, `DELETE /api/spaces/${space}`);
  expect((await send(other, "GET /api/apps")).status).toBe(401);
  await changesOfOther.text();
  expect((await redeem(waiting.href)).status).toBe(401);
  expect(await listSpaces()).toStrictEqual([]);
  // Only the space is gone, and the owner keeps their own session.
  expect((await send(owner, "GET /api/entities/chore/rows")).status).toBe(200);
  expect((await send(owner, "GET /api/apps/chores")).status).toBe(200);
  expect(await runEffect(listSessions)).toHaveLength(1);
});

it("has a table and an app in one space at most", async () => {
  const [home, work] = [await createSpace("Home"), await createSpace("Work")];
  const spaces = (await listSpaces()).map(({ id, tables, apps }) => ({
    id,
    tables,
    apps: apps.map(({ slug }) => slug),
  }));
  expect(spaces).toStrictEqual([
    { id: home, tables: [], apps: [] },
    { id: work, tables: ["chore"], apps: ["chores"] },
  ]);
});

it("does not share a new app because one with its name was shared", async () => {
  await createSpace();
  await runEffect(deleteApp("chores"));
  await saveApp("chores", ["chore"]);
  expect((await listSpaces())[0]?.apps).toStrictEqual([]);

  await createSpace();
  rmSync(join(getApps(), "chores"), { recursive: true });
  await saveApp("chores", ["chore"]);
  expect((await listSpaces())[1]?.apps).toStrictEqual([]);
});

const ask = async (token: string, app: string, table: string) =>
  (await askForApp(token, `SELECT title FROM entity_${table}`, app)).status;

it("lets an app read only the tables that the owner approved for it", async () => {
  const guest = await enter((await invite(await createSpace())).href);
  expect(await ask(owner, "chores", "chore")).toBe(200);
  expect(await ask(owner, "chores", "salary")).toBe(400);
  expect(await ask(owner, "nope", "chore")).toBe(404);
  // Also when the guest may see the table, but through another app.
  expect(await ask(guest, "chores", "chore")).toBe(200);
  expect(await ask(guest, "salarys", "chore")).toBe(404);

  await changeTables("chores", ["salary"]);
  expect(await ask(owner, "chores", "chore")).toBe(400);
  expect(await ask(owner, "chores", "salary")).toBe(200);
});

it.each(['{ "name": "Chores" }', '{ "name": "Chores", "tables": "chore" }'])(
  "lets an app read nothing when it does not know what the owner approved: %s",
  async (manifest) => {
    writeFileSync(join(getApps(), "chores/app.json"), manifest);
    const apps = await read(send(owner, "GET /api/apps"), Schema.Array(appSummarySchema));
    expect(apps[0]).toMatchObject({ slug: "chores", tables: [] });
    expect(await ask(owner, "chores", "chore")).toBe(400);
  },
);

it("shares an app together with its tables, and takes both out of another space", async () => {
  const work = await createSpace("Work");
  const home = await read(send(owner, "POST /api/spaces", { name: "Home" }), spaceSchema);
  await changeTables("chores", ["chore", "salary"]);
  expect((await listSpaces())[0]?.tables).toStrictEqual(["chore"]);

  await send(owner, `PUT /api/spaces/${home.id}/apps/chores`);
  expect(await listSpaces()).toMatchObject([
    { id: work, tables: [], apps: [] },
    { id: home.id, tables: ["chore", "salary"], apps: [{ slug: "chores" }] },
  ]);
});

const listTables = async () => (await listSpaces())[0]?.tables;

it("takes the tables that came with an app out with it, but not those that are needed or chosen", async () => {
  const { id } = await read(send(owner, "POST /api/spaces", { name: "Home" }), spaceSchema);
  const share = (app: string) => send(owner, `PUT /api/spaces/${id}/apps/${app}`);
  const unshare = (app: string) => send(owner, `DELETE /api/spaces/${id}/apps/${app}`);
  await changeTables("chores", ["chore", "salary"]);

  // Salarys still needs the one, and nothing the other.
  await share("chores");
  await share("salarys");
  await unshare("chores");
  expect(await listTables()).toStrictEqual(["salary"]);
  await unshare("salarys");
  expect(await listTables()).toStrictEqual([]);

  await send(owner, `PUT /api/spaces/${id}/tables/chore`);
  await share("chores");
  await runEffect(deleteApp("chores"));
  expect(await listTables()).toStrictEqual(["chore"]);
});

const toEvent = (...changed: string[]) =>
  `data: ${JSON.stringify({ type: "changed", topics: changed })}\n\n`;

it("tells a guest only of changes to what they can see", async () => {
  const space = await createSpace();
  const guest = await enter((await invite(space)).href);
  const { body } = await send(guest, "GET /api/changes");
  const reader = body?.pipeThrough(new TextDecoderStream()).getReader();
  const hear = async () => (await reader?.read())?.value;
  expect(await hear()).toBe('data: {"type":"following"}\n\n');

  announce([topics.chat("secret"), topics.thread, topics.devices, topics.automations]);
  await addRow("salary", "More");
  await saveApp("diary", ["salary"]);
  await runEffect(createEntity({ name: "diary", columns: [] }));
  await addRow("chore", "Dishes");
  // The first that they hear, so nothing was told of what came before.
  expect(await hear()).toBe(toEvent(topics.rows("chore")));

  writeFileSync(join(getApps(), "chores/app.json"), '{ "name": "Our chores" }');
  announce([topics.apps, topics.app("chores")]);
  expect(await hear()).toBe(toEvent(topics.apps, topics.app("chores")));

  await send(owner, `DELETE /api/spaces/${space}/tables/chore`);
  expect(await hear()).toBe(toEvent(topics.entities, topics.rows("chore")));
  await send(owner, `PUT /api/spaces/${space}/tables/salary`);
  expect(await hear()).toBe(toEvent(topics.entities, topics.rows("salary")));
  await reader?.cancel();
});
