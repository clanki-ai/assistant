import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { API_VERSION } from "@clanki/contracts/api/schemas";

import { createConnection } from "./connection.ts";

const TOKEN = "the-token-of-the-session";

let nextToken: string;
let saved: string | null;
let received: Array<{
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}>;
let session: { status: number; body: unknown };
let server: ReturnType<typeof createServer>;
const onRefused = vi.fn<(problem: { title: string }) => void>();

const connection = () =>
  createConnection({
    vault: {
      exists: () => saved !== null,
      load: () => Promise.resolve(saved ?? ""),
      save: (text) => {
        saved = text;
        return Promise.resolve();
      },
      remove: () => {
        saved = null;
      },
    },
    openSocket: () => {
      throw new Error("Not a link for the relay");
    },
    onRefused,
  });

async function connect(opened = connection()) {
  const address = server.address();
  const port = typeof address === "object" ? address?.port : null;
  const leavePrevious = await opened.open({
    server: { type: "token", origin: `http://127.0.0.1:${port}`, token: null },
    token: "one-time",
  });
  await leavePrevious();
  return opened;
}

beforeEach(async () => {
  nextToken = TOKEN;
  saved = null;
  received = [];
  session = { status: 200, body: { data: { kind: "app", apiVersion: API_VERSION } } };
  onRefused.mockClear();
  server = createServer((request, response) => {
    void request.toArray().then((chunks: Buffer[]) => {
      const { url, headers, method } = request;
      received.push({ method, url, headers, body: Buffer.concat(chunks).toString() });
      const isOpening = method === "POST" && url === "/api/session";
      response.writeHead(isOpening ? 200 : session.status, {
        "content-type": "application/json",
        "set-cookie": "a=b",
      });
      response.end(JSON.stringify(isOpening ? { data: { token: nextToken } } : session.body));
    });
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

it("passes a request of the window to its server only, with its own authorization", async () => {
  const opened = await connect();
  const response = await opened.answer(
    new Request("clanki-app://evil.example/api/chats?a=1", {
      method: "POST",
      headers: { authorization: "Bearer other", "x-other": "1", "content-type": "text/plain" },
      body: "hello",
    }),
  );
  const last = received.at(-1);
  expect(last).toMatchObject({ url: "/api/chats?a=1", body: "hello" });
  expect(last?.headers).toMatchObject({
    authorization: `Bearer ${TOKEN}`,
    "content-type": "text/plain",
  });
  expect(last?.headers).not.toHaveProperty("x-other");
  const seen = JSON.stringify([...response.headers]) + (await response.text());
  expect(seen).not.toContain(TOKEN);
  expect(seen).not.toContain("a=b");
});

it("is still connected after a restart", async () => {
  await connect();
  expect(await connection().check()).toBeNull();
  expect(received.at(-1)?.headers.authorization).toBe(`Bearer ${TOKEN}`);
});

it.each([
  [API_VERSION + 1, "This app is older than your Clanki"],
  [API_VERSION - 1, "Your Clanki is older than this app"],
  [undefined, "Your Clanki is older than this app"],
])("says which side to update when the server has version %s", async (apiVersion, title) => {
  const opened = await connect();
  session.body = { data: { kind: "app", apiVersion } };
  expect(await opened.check()).toMatchObject({ title });
});

it("says that this computer was removed, and keeps the choice until the user makes another", async () => {
  const opened = await connect();
  session = { status: 401, body: { error: { code: "unauthorized", message: "No" } } };
  await opened.answer(new Request("clanki-app://clanki/api/chats"));
  expect(onRefused).toHaveBeenCalledWith(
    expect.objectContaining({ title: "This computer is no longer connected" }),
  );
  expect(await opened.check()).toMatchObject({ title: "This computer is no longer connected" });
  expect(opened.exists()).toBe(true);
  opened.forget();
  expect(opened.exists()).toBe(false);
});

it("ends the session on the previous server after it connected to another one", async () => {
  const opened = await connect();
  nextToken = "the-second-token";
  await connect(opened);
  expect(received.at(-1)).toMatchObject({
    method: "DELETE",
    url: "/api/session",
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  await opened.check();
  expect(received.at(-1)?.headers.authorization).toBe("Bearer the-second-token");
});

it("passes on the browser that comes back from a sign-in that began in the window", async () => {
  const opened = await connect();
  await opened.answer(
    new Request("clanki-app://clanki/api/mcp-servers", { method: "POST", body: "{}" }),
  );
  const port = String(received.at(-1)?.headers["clanki-return-port"]);
  const callback = `http://127.0.0.1:${port}/api/mcp-sign-in/callback`;

  const page = await fetch(`${callback}?state=a&code=b&other=c`);
  expect(await page.text()).toContain("You can close this page");
  expect(received.at(-1)).toMatchObject({
    method: "POST",
    url: "/api/mcp-sign-in",
    headers: { authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ state: "a", code: "b" }),
  });

  session = { status: 409, body: { error: { code: "no_sign_in", message: "Too <b>late" } } };
  const refused = await fetch(`${callback}?state=a&code=b`);
  expect(refused.status).toBe(409);
  expect(await refused.text()).toContain("Too &#60;b&#62;late");
  expect(await fetch(callback)).toMatchObject({ status: 404 });
});
