import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { homedir } from "node:os";
import { inspect } from "node:util";
import { gunzipSync } from "node:zlib";

import { captureException, close } from "@sentry/node";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql/node";
import * as Schema from "effect/Schema";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";

import { setUpTestHome } from "#/test/home.ts";

import { captureUnexpectedError } from "./capture.ts";
import { flushServerSentry, initServerSentry } from "./server.ts";

const { settingsFile } = setUpTestHome();
const allow = (errorReports: boolean) =>
  writeFileSync(settingsFile, JSON.stringify({ errorReports }));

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
  allow(true);
  received = "";
  vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
    received += inspect(parts);
  });
  vi.spyOn(console, "info").mockImplementation(() => {});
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
  expect(received).toContain('"url":"/api/x"');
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

it("sends nothing unless the owner allows it, from one moment to the next", async () => {
  // Without what it logs.
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Not written out, because a report quotes the lines around an error.
  const refused = randomUUID();
  allow(false);
  captureUnexpectedError(new Error(refused));
  await flushServerSentry();
  expect(received).toBe("");

  allow(true);
  captureUnexpectedError(new Error("while it is on"));
  await flushServerSentry();
  expect(received).toContain("while it is on");
  expect(received).not.toContain(refused);
});

it("reports no path of the home folder", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error(`No file ${homedir()}/notes.txt`);
  error.stack = `Error: ${error.message}\n    at read (${homedir()}/clanki/read.js:1:1)`;
  captureUnexpectedError(error);
  await flushServerSentry();
  expect(received).toContain("~/notes.txt");
  expect(received).toContain("~/clanki/read.js");
  expect(received).not.toContain(homedir());
});
