import * as Effect from "effect/Effect";
import * as Pool from "effect/Pool";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { EntityQueries } from "@clanki/db/entity-queries";
import { setUpTestDatabase } from "@clanki/db/testing";
import { writeApp } from "#/lib/apps.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";

import { appQueryRoute } from "./app-query.ts";

vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
setUpTestHome();
setUpTestDatabase();
afterEach(() => stopServices());

const countUsed = () =>
  runEffect(
    EntityQueries.use(({ processes }) => Effect.map(Pool.stats(processes), ({ used }) => used)),
  );

it("ends a query when the sender leaves, and has its place free then", async () => {
  const app = { action: "create", name: "endless", brief: "Counts", tables: [] } as const;
  await runEffect(writeApp(app, "<p>", null));
  const sender = new AbortController();
  const asking = callApi(appQueryRoute, "POST", {
    body: {
      app: "endless",
      sql: "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n",
    },
    signal: sender.signal,
  });
  await vi.waitFor(async () => expect(await countUsed()).toBe(1));

  sender.abort();
  expect((await asking).status).toBe(503);
  expect(await countUsed()).toBe(0);
});
