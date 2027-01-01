import { once } from "node:events";
import { createServer } from "node:http";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { stopServices } from "#/lib/services.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";
import { setUpTestDatabase } from "@clanki/db/testing";

import { errorReportsRoute } from "./error-reports.ts";

vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
setUpTestHome();
setUpTestDatabase();

const received: Array<{ url: string | undefined; body: string }> = [];
const sentry = createServer((request, response) => {
  void request.toArray().then((chunks: Buffer[]) => {
    received.push({ url: request.url, body: Buffer.concat(chunks).toString() });
    response.end("{}");
  });
});
let dsn: string;

beforeAll(async () => {
  await once(sentry.listen(0, "127.0.0.1"), "listening");
  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }))(sentry.address());
  dsn = `http://key@127.0.0.1:${port}/below/42`;
  vi.stubEnv("SENTRY_DSN", dsn);
});
afterAll(async () => {
  await stopServices();
  sentry.close();
});

const load = async (): Promise<unknown> => (await callApi(errorReportsRoute, "GET")).json();
const choose = (isOn: boolean) => callApi(errorReportsRoute, "PUT", { body: { isOn } });
const report = (envelope: string) => callApi(errorReportsRoute, "POST", { body: { envelope } });

it("passes on errors of the web app only while the owner allows it", async () => {
  expect(await load()).toMatchObject({ data: { dsn, isOn: null } });
  expect((await report("before the choice")).status).toBe(200);
  await choose(true);
  expect(await load()).toMatchObject({ data: { isOn: true } });
  await report("allowed");
  await choose(false);
  expect(await load()).toMatchObject({ data: { isOn: false } });
  await report("refused");

  expect(received).toStrictEqual([
    { url: "/below/api/42/envelope/?sentry_key=key&sentry_version=7", body: "allowed" },
  ]);
});
