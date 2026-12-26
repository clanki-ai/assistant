import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createOneTimeLink } from "#/lib/auth/links.ts";
import { findSession } from "#/lib/auth/sessions.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { oneTimeLinks } from "@clanki/db/auth-schema";
import { createTestUser, openTestDatabase } from "@clanki/db/testing";

import { sessionRoute } from "./session.ts";

let database: Awaited<ReturnType<typeof openTestDatabase>>;
vi.stubEnv("CLANKI_HOME", "/nonexistent");
beforeEach(async () => {
  database = await openTestDatabase();
  await createTestUser(database.db);
});
afterEach(async () => {
  await stopServices();
  vi.restoreAllMocks();
  database.dispose();
});

function signIn(body: string | ReadableStream<Uint8Array>): Promise<Response> {
  const init = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    duplex: "half",
  };
  const request = new Request("http://127.0.0.1:3000/api/session", init);
  return sessionRoute.handle("POST", { request, params: {} });
}

it("finishes a sign-in that has used its link when the server stops", async () => {
  const { href } = await runEffect(createOneTimeLink("http://127.0.0.1:3000"));
  const deleteFrom = database.db.delete.bind(database.db);
  let stopping: Promise<void> | undefined;
  vi.spyOn(database.db, "delete").mockImplementationOnce((table) => {
    stopping = stopServices();
    return deleteFrom(table);
  });

  const response = await signIn(JSON.stringify({ link: new URL(href).hash.slice(1) }));
  await stopping;

  expect(await database.db.$count(oneTimeLinks)).toBe(0);
  const token = /[=]([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
  expect(await runEffect(findSession(token, "cookie"))).toMatchObject({ kind: "browser" });
});

it("does not keep the server from stopping while a credential is still being sent", async () => {
  const reading = Promise.withResolvers<undefined>();
  const neverEnds = new ReadableStream<Uint8Array>(
    { pull: () => reading.resolve(undefined) },
    { highWaterMark: 0 },
  );
  const response = signIn(neverEnds);
  await reading.promise;
  await stopServices();
  expect((await response).status).toBe(503);
});
