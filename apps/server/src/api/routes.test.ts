import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import * as contracts from "@clanki/contracts/api/endpoints";
import { isProtectedApiPath } from "#/lib/auth-policy.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { answer } from "#/server.ts";
import { testSession } from "#/test/session.ts";

import { routes } from "./routes.ts";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Promise.resolve(session),
}));
// No database is open, so a handler that does anything before its checks fails in another way.
vi.mock(import("#/lib/runtime.ts"), () => ({
  startRuntime: () => Promise.resolve(),
  stopRuntime: () => Promise.resolve(),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");
beforeEach(() => {
  session = null;
});

const PAGE = "the page";
const site = { answer: () => Promise.resolve(new Response(PAGE)), inlineScripts: [] };
const isProtected = ({ path }: { path: string }) => isProtectedApiPath(path);
const fill = (path: string) => path.replaceAll(/\$\w+/g, "1");
const createRequest = (method: string, path: string, headers = {}, host = "127.0.0.1:3000") =>
  new Request(`http://${host}${path}`, { method, headers });
const send = (...args: Parameters<typeof createRequest>) => answer(createRequest(...args), site);

const everyMethod = routes.flatMap((route) => route.methods.map((method) => ({ route, method })));

it("answers every contract that clients can call", () => {
  expect(routes.map(({ path }) => path).toSorted()).toStrictEqual(
    Object.values(contracts)
      .map(({ path }) => path)
      .toSorted(),
  );
});

it("leaves only the session itself open", () => {
  const open = routes.filter((route) => !isProtected(route));
  expect(open.map(({ path }) => path)).toStrictEqual(["/api/session"]);
});

it.each(everyMethod.filter(({ route }) => isProtected(route)))(
  "$method $route.path needs a session, in the app and in its handler",
  async ({ route, method }) => {
    const path = fill(route.path);
    const names = route.path.split("/").filter((segment) => segment.startsWith("$"));
    const params = Object.fromEntries(names.map((name) => [name.slice(1), "1"]));

    expect((await send(method, path)).status).toBe(401);
    const request = createRequest(method, path);
    expect((await route.handle(method, { request, params })).status).toBe(401);
  },
);

it.each(everyMethod)("$method $route.path refuses other hosts", async ({ route, method }) => {
  session = testSession;
  expect((await send(method, fill(route.path), {}, "192.0.2.1:3000")).status).toBe(421);
});

it.each(everyMethod.filter(({ method }) => method !== "GET"))(
  "$method $route.path refuses other sites",
  async ({ route, method }) => {
    session = testSession;
    const path = fill(route.path);
    expect((await send(method, path, { origin: "http://evil.example" })).status).toBe(403);
    expect((await send(method, path, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  },
);

// `server.test.ts` checks what is served, because that needs a database.
it.each([
  ...everyMethod.filter(({ route }) => isProtected(route)),
  { method: "GET", route: { path: "/api/nope" } },
])("$method $route.path lets no client save its refusal", async ({ route, method }) => {
  const path = fill(route.path);
  for (const response of [
    await send(method, path),
    await send(method, path, {}, "192.0.2.1:3000"),
  ]) {
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

it("refuses other hosts before it sends the page or a file", async () => {
  expect(await (await send("GET", "/connect")).text()).toBe(PAGE);
  expect((await send("GET", "/connect", {}, "192.0.2.1:3000")).status).toBe(421);
  expect((await send("GET", "/robots.txt", {}, "192.0.2.1:3000")).status).toBe(421);
});

describe("an address under /api without a route", () => {
  it.each([
    "/api",
    "/api/",
    "/api/nope",
    "/API/nope",
    "//api/entities",
    "/api//entities",
    "/api/entities//",
    "/api%00/entities",
    "/api%09/entities",
    "/%00api/entities",
    "/a%0Dpi/entities",
    "/api%20/entities",
    "/api/entities%00",
    "/api/entities%zz",
    "/api%00/entities%zz",
    "/api%2Fentities",
    "/api%252Fentities",
    "/api%5Centities",
    "/%2561pi/entities",
    "/%252561pi/entities",
    "/x%2F..%2Fapi/entities",
    "/x/%252e%252e/api/entities",
    "/api/%252e%252e/connect",
    "/.%2Fapi/entities",
    "/api%2Fsession",
    "/api/sessio%256e",
  ])("%s gets the JSON of the API, after the check of the session", async (path) => {
    const headers = { accept: "text/html" };
    expect((await send("GET", path, headers)).status).toBe(401);

    session = testSession;
    const response = await send("GET", path, headers);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it.each(["/apis", "/x/api/entities", "/connect", "/entities/api"])(
    "%s is not one",
    async (path) => {
      expect(await (await send("GET", path)).text()).toBe(PAGE);
    },
  );
});

it("names the methods of a route when it does not have the one asked for", async () => {
  expect((await send("PUT", "/api/entities")).status).toBe(401);
  session = testSession;
  const response = await send("PUT", "/api/entities");
  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("GET, HEAD, POST, PATCH");
  expect(await response.json()).toMatchObject({ error: { code: "method_not_allowed" } });
});

it.each(
  [
    { method: "PUT", path: "/api/phone-address" },
    { method: "POST", path: "/api/pairing-links" },
    { method: "DELETE", path: "/api/pairing-links/$id" },
    { method: "GET", path: "/api/tailscale" },
    { method: "PUT", path: "/api/tailscale" },
  ].flatMap((route) => (["browser", "app"] as const).map((kind) => ({ ...route, kind }))),
)("$method $path refuses the session of a $kind", async ({ method, path, kind }) => {
  session = { ...testSession, kind };
  expect((await send(method, fill(path))).status).toBe(403);
});
