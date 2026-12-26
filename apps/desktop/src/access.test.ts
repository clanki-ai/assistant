/* oxlint-disable clanki/no-real-time-wait-in-tests -- renewals run on a real server, and some tests check that nothing happens for a while */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { keepAccess } from "./access.ts";

let home: string;
let server: Server;
/** What answers on the port of the server. */
let received: string[];
let isGenuine: boolean;
/** Whether the server accepts the session of the window. */
let isOpen: boolean;
let isServerRunning: boolean;
let refuse: () => void;
const onRenewed = vi.fn<() => void>();
const onFailed = vi.fn<(reason: string) => void>();

/** Opens the window. Afterwards, `refuse()` is what the window reports about a 401. */
beforeEach(async () => {
  vi.resetAllMocks();
  received = [];
  isGenuine = true;
  isOpen = false;
  isServerRunning = true;
  home = mkdtempSync(join(tmpdir(), "clanki-access-"));
  mkdirSync(join(home, "data"));
  writeFileSync(join(home, "data/local-secret"), "the-secret");

  server = createServer((request, response) => {
    received.push(request.method ?? "");
    const opens = isGenuine && request.method === "POST";
    isOpen ||= opens;
    response
      .writeHead(isOpen ? 204 : 401, opens ? { "set-cookie": "a=b; Path=/; Max-Age=60" } : {})
      .end();
  });
  const port = await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address?.port);
    });
  });
  await keepAccess({
    session: {
      cookies: { get: () => Promise.resolve([]), set: () => Promise.resolve() },
      webRequest: {
        onCompleted: (_filter, listener) => {
          refuse = () => listener({ statusCode: 401 });
        },
      },
    },
    origin: `http://127.0.0.1:${String(port)}`,
    home,
    isServerRunning: () => isServerRunning,
    onRenewed,
    onFailed,
  });
  received = [];
  isOpen = false;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
  rmSync(home, { recursive: true, force: true });
});

const countSecrets = () => received.filter((method) => method === "POST").length;

it("opens another session when the server ended the one it had", async () => {
  refuse();
  await vi.waitFor(() => expect(onRenewed).toHaveBeenCalledOnce());
  expect(onFailed).not.toHaveBeenCalled();
});

it("opens another each time, also shortly after the last", async () => {
  for (let count = 1; count <= 3; count++) {
    isOpen = false;
    refuse();
    await vi.waitFor(() => expect(onRenewed).toHaveBeenCalledTimes(count));
    await sleep(5);
  }
  expect(onFailed).not.toHaveBeenCalled();
});

it("sends nothing to a program that took the port of a server that stopped", async () => {
  isServerRunning = false;
  refuse();
  await sleep(100);
  expect(received).toStrictEqual([]);
});

it("does not send the secret when the server stops during a renewal", async () => {
  server.once("request", () => {
    isServerRunning = false;
  });
  refuse();
  await vi.waitFor(() => expect(received).toStrictEqual(["GET"]));
  await sleep(100);
  expect(countSecrets()).toBe(0);
});

it.each([
  ["it", () => (isGenuine = false)],
  [
    "the sessions it opens",
    () =>
      server.on("request", () => {
        isOpen = false;
      }),
  ],
])("sends the secret once to something that keeps refusing %s", async (_what, breakServer) => {
  breakServer();
  for (let i = 0; i < 20; i++) {
    refuse();
    await sleep(5);
  }
  expect(countSecrets()).toBe(1);
  expect(onFailed).toHaveBeenCalledOnce();
});
