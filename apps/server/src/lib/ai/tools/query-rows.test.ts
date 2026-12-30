import { type Turn, createScriptedProvider } from "@clanki/providers/testing";
import * as Effect from "effect/Effect";
import * as Pool from "effect/Pool";
import { afterEach, assert, beforeEach, expect, it, vi } from "vite-plus/test";

import { EntityQueries } from "@clanki/db/entity-queries";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import { threadRoute } from "#/api/routes/thread.ts";
import { chooseModelForNewChats } from "#/lib/ai/settings.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { readFenced } from "#/test/fence.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

import { createAgentTools } from "./server.ts";

const runTurn = vi.fn<(turn: Turn) => Promise<void>>();
vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({ runTurn: (turn) => runTurn(turn) });
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
setUpTestHome();
const database = setUpTestDatabase();
beforeEach(async () => {
  await createTestUser(database.db);
  await runEffect(chooseModelForNewChats({ provider: "claude", model: "big" }));
  const column = { name: "title", type: "text", required: true } as const;
  await runEffect(createEntity({ name: "book", columns: [column] }));
  await runEffect(insertRows("book", [{ title: "Emma" }, { title: "Ulysses" }]));
});
afterEach(() => stopServices());

it("reads rows without approval, refuses all else, and says when an answer is too long", async () => {
  const queries = [
    { sql: "SELECT title FROM entity_book WHERE title LIKE ?", params: ["em%"] },
    { sql: "DELETE FROM entity_book" },
    { sql: "SELECT * FROM sessions" },
    { sql: "SELECT hex(zeroblob(50000)) AS body FROM entity_book" },
  ];
  const asked = Promise.withResolvers<Array<Awaited<ReturnType<Turn["gate"]["run"]>>>>();
  runTurn.mockImplementationOnce(async ({ gate }) => {
    const answers = [];
    for (const [index, args] of queries.entries()) {
      answers.push(await gate.run({ id: `call-${index}`, name: "query_rows", args }));
    }
    asked.resolve(answers);
  });

  await callApi(threadRoute, "POST", { body: { text: "Which books do I have?" } });

  const results = await asked.promise;
  expect(results.map(({ isError }) => isError)).toStrictEqual([false, true, true, false]);
  const [found, write, otherTable, long] = results.map(({ text }) => text);
  expect(readFenced(found ?? "")).toBe('[{"title":"Emma"}]');
  expect(write).toContain("may only read rows");
  expect(otherTable).toContain("only the tables of entities");
  expect(long).toMatch(/cut off.*only the columns you need/);
});

const countUsed = () =>
  runEffect(
    EntityQueries.use(({ processes }) => Effect.map(Pool.stats(processes), ({ used }) => used)),
  );

it("ends a query when the answer is stopped", async () => {
  const tools = await runEffect(
    createAgentTools(testSession.userId, { provider: "claude", model: null }, { notes: null }),
  );
  const turn = new AbortController();
  const sql =
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n";
  const tool = tools.find(({ name }) => name === "query_rows");
  assert(tool);
  const asking = Effect.runPromise(tool.execute({ sql }, turn.signal, "call-1"));
  await vi.waitFor(async () => expect(await countUsed()).toBe(1));

  turn.abort();

  await expect(asking).rejects.toThrow("was stopped");
  expect(await countUsed()).toBe(0);
});
