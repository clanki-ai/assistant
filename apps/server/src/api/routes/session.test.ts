import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createOneTimeLink, getSessionFromRequest } from "#/lib/auth/index.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { oneTimeLinks } from "@clanki/db/schema";
import { createTestUser, setUpTestDatabase } from "@clanki/db/testing";

import { sessionRoute } from "./session.ts";

const database = setUpTestDatabase();
vi.stubEnv("CLANKI_HOME", "/nonexistent");
beforeEach(async () => {
  await createTestUser(database.db);
});
afterEach(async () => {
  await stopServices();
  vi.restoreAllMocks();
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
  const cookie = (response.headers.get("set-cookie") ?? "").replace(/;.*/, "");
  const request = new Request("http://127.0.0.1:3000", { headers: { cookie } });
  expect(await runEffect(getSessionFromRequest(request))).toMatchObject({ kind: "browser" });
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
