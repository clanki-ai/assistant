import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { inspect } from "node:util";
import { gunzipSync } from "node:zlib";

import { captureException, close } from "@sentry/node";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql/node";
import * as Schema from "effect/Schema";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";

import { automations } from "@clanki/db/schema";
import { handleApiError } from "#/lib/api/response.ts";

import { captureUnexpectedError } from "./capture.ts";
import { flushServerSentry, initServerSentry } from "./server.ts";

let received: string;
let sentry: Server;
let app: Server;

const parseAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));

async function listen(server: Server): Promise<number> {
  await once(server.listen(0, "127.0.0.1"), "listening");
  return parseAddress(server.address()).port;
}

/** Once, because closing Sentry does not make room for another. */
beforeAll(async () => {
  sentry = createServer((request, response) => {
    void request.toArray().then((chunks: Buffer[]) => {
      const body = Buffer.concat(chunks);
      const isZipped = request.headers["content-encoding"] === "gzip";
      received += (isZipped ? gunzipSync(body) : body).toString();
      response.end("{}");
    });
  });
  initServerSentry({ dsn: `http://public@127.0.0.1:${await listen(sentry)}/1` });
});

beforeEach(() => {
  received = "";
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    received += inspect(parts);
  });
  vi.spyOn(console, "info").mockImplementation(() => {});
  // Like the real one, an app that reads the request and then fails.
  app = createServer((request, response) => {
    void request.toArray().then(() => {
      captureUnexpectedError(new Error("it failed"));
      response.end();
    });
  });
});
afterEach(() => {
  app.close();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await close();
  sentry.close();
});

it("reports an error without what came with the request or was logged", async () => {
  console.info("Sign in at http://localhost/connect#in-the-console");
  await fetch(`http://127.0.0.1:${await listen(app)}/api/x?token=in-the-query`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=in-a-cookie" },
    body: JSON.stringify({ password: "in-the-body", key: "also-in-the-body" }),
  });
  await flushServerSentry();

  expect(received).toContain("it failed");
  expect(received).toContain('/api/x"');
  expect(received).not.toMatch(/in-(?:the|a)-/);
});

it("reports only the origin of a request to elsewhere, whose path can be a password", async () => {
  await fetch(`http://127.0.0.1:${await listen(app)}/hook/in-the-path?token=in-the-query`);
  captureUnexpectedError(new Error("after the webhook"));
  await flushServerSentry();

  const reported = /"breadcrumbs":\[(.*?)\]/.exec(
    received.split("after the webhook").at(-1) ?? "",
  )?.[1];
  expect(reported).toMatch(/"url":"http:\/\/127\.0\.0\.1:\d+"/);
  expect(reported).toContain('"status_code":200');
  expect(reported).not.toContain("in-the-");
});

it("reports a failed save of an automation without the headers of its webhook", async () => {
  const value = `Bearer ${randomUUID()}`;
  const step = { key: "call", type: "webhook", headers: { Authorization: value } };
  const db = drizzle(":memory:");
  const definition = JSON.stringify({ steps: [step] });
  const values = { userId: "u1", name: "Call", definition };
  const failure = await db
    .insert(automations)
    .values(values)
    .catch((error: unknown) => error);
  const response = handleApiError(failure);
  await flushServerSentry();

  expect(response.status).toBe(500);
  expect(received.match(/Failed query: insert into .{0,2}automations/g)?.length).toBeGreaterThan(1);
  expect(received + (await response.text())).not.toContain(value);
});

it("reports and logs a failed statement without its values", async () => {
  const db = drizzle(":memory:");
  // Not written out, because a report quotes the lines around an error.
  const value = randomUUID();
  // A new error each time, because an error that was reported has no values any more.
  const fail = (): Promise<unknown> =>
    db.run(sql`INSERT INTO missing VALUES (${value})`).catch((error: unknown) => error);
  captureUnexpectedError(await fail());
  captureUnexpectedError(new Error("Outer", { cause: await fail() }));
  captureUnexpectedError(new Error("With details"), { error: await fail(), all: [await fail()] });
  // As Sentry itself does for a promise that nobody handles.
  captureException(new AggregateError([await fail()], "Several"));
  await flushServerSentry();

  expect(received).toContain('"value":"Several"');
  expect(received).toContain("INSERT INTO missing");
  expect(received).toContain("no such table");
  expect(received).not.toContain(value);
});
