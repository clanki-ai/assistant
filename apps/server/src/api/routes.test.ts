import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import * as contracts from "@clanki/contracts/api/endpoints";
import { AppError } from "@clanki/contracts/errors";
import { isProtectedApiRequest, TUNNEL_ORIGIN } from "#/lib/auth-policy.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { answer } from "#/server.ts";
import { testSession } from "#/test/session.ts";

import { routes } from "./routes.ts";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(session),
}));
const WORK_BEGINS = 418;
class WorkBegins extends AppError {
  readonly _tag = "WorkBegins";

  constructor() {
    super("The checks let this through", "work_begins", WORK_BEGINS);
  }
}
const beginWork = vi.fn<(userId: string) => Effect.Effect<never, WorkBegins>>(() =>
  Effect.fail(new WorkBegins()),
);
vi.mock(import("#/lib/api/effect.ts"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    runAuthenticatedApiEffect: (request) => original.runAuthenticatedApiEffect(request, beginWork),
    runDesktopApiEffect: (request) => original.runDesktopApiEffect(request, beginWork),
    runAppApiEffect: (request) => original.runAppApiEffect(request, beginWork),
    runSpaceApiEffect: (request) =>
      original.runSpaceApiEffect(request, (_reach, { userId }) => beginWork(userId)),
  };
});
// No database is open, so a handler that does anything before its checks fails in another way.
vi.mock(import("#/lib/runtime.ts"), () => ({
  startRuntime: () => Promise.resolve(),
  stopRuntime: () => Promise.resolve(),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");
// The requests below are for the default port.
vi.stubEnv("PORT", "");
beforeEach(() => {
  session = null;
});

const PAGE = "the page";
const site = { answer: () => Promise.resolve(new Response(PAGE)), inlineScripts: [] };
const fill = (path: string) => path.replaceAll(/\$\w+/g, "1");
const createRequest = (method: string, path: string, headers = {}, host = "127.0.0.1:3000") =>
  new Request(`http://${host}${path}`, { method, headers });
const isProtected = ({ path }: { path: string }) =>
  isProtectedApiRequest(createRequest("GET", path));
const send = (...args: Parameters<typeof createRequest>) => answer(createRequest(...args), site);

const everyMethod = routes.flatMap((route) => route.methods.map((method) => ({ route, method })));

it("answers every contract that clients can call", () => {
  expect(routes.map(({ path }) => path).toSorted()).toStrictEqual(
    Object.values(contracts)
      .map(({ path }) => path)
      .toSorted(),
  );
});

it("leaves only the session itself and the way back from a sign-in open", () => {
  const open = routes.filter((route) => !isProtected(route));
  expect(open.map(({ path }) => path)).toStrictEqual(["/api/mcp-sign-in/callback", "/api/session"]);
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
    expect((await send(method, path, { origin: "null" })).status).toBe(403);
    expect((await send(method, path, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send(method, path, { "sec-fetch-site": "same-site" })).status).toBe(403);
  },
);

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

it("lets nobody on the network claim the host of requests through Connect", async () => {
  const { host } = new URL(TUNNEL_ORIGIN);
  expect((await send("GET", "/api/session", {}, host)).status).toBe(421);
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
    "/api/auth/callback/google",
    "/api/session/more",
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
  expect(response.headers.get("allow")).toBe("GET, HEAD, POST");
  expect(await response.json()).toMatchObject({ error: { code: "method_not_allowed" } });
});

it("begins the work of every route for the user of the desktop app", async () => {
  session = { ...testSession, kind: "desktop" };
  beginWork.mockClear();
  const isOpen = everyMethod.filter(({ route }) => isProtected(route));
  for (const { route, method } of isOpen) {
    expect((await send(method, fill(route.path))).status).toBe(WORK_BEGINS);
  }
  expect(beginWork.mock.calls.map(([userId]) => userId)).toStrictEqual(
    isOpen.map(() => testSession.userId),
  );
});

// Before a route joins this list, its handler must keep to the space of the guest.
it.each(["app", "browser", "desktop"] as const)(
  "lets a guest with the session of a %s begin only this, in the app and in its handler",
  async (kind) => {
    session = { ...testSession, kind, guest: { memberId: "member-1", spaceId: "space-1" } };
    const answers = await Promise.all(
      everyMethod
        .filter(({ route }) => isProtected(route))
        .map(async ({ route, method }) => {
          const path = fill(route.path);
          const params = Object.fromEntries(
            [...route.path.matchAll(/\$(\w+)/g)].map(([, name = ""]) => [name, "1"]),
          );
          const handled = await route.handle(method, {
            request: createRequest(method, path),
            params,
          });
          return {
            name: `${method} ${route.path}`,
            statuses: [(await send(method, path)).status, handled.status],
          };
        }),
    );
    const refused = answers.filter(({ statuses }) => statuses.every((status) => status === 401));
    const begun = answers.filter(({ statuses }) =>
      statuses.every((status) => status === WORK_BEGINS),
    );
    expect(begun.map(({ name }) => name).toSorted()).toStrictEqual([
      "GET /api/apps",
      "GET /api/apps/$slug",
      "GET /api/changes",
      "GET /api/entities",
      "GET /api/entities/$entity/rows",
      "POST /api/app-query",
    ]);
    expect(refused).toHaveLength(answers.length - begun.length);
    expect((await send("GET", "/api/nope")).status).toBe(401);
    expect((await send("PUT", "/api/apps")).status).toBe(401);
  },
);

// Asks every route, so that this list cannot miss one that only the desktop app may use.
it.each(["browser", "app"] as const)("refuses the session of a %s only here", async (kind) => {
  session = { ...testSession, kind };
  const answers = await Promise.all(
    everyMethod
      .filter(({ route }) => isProtected(route))
      .map(async ({ route, method }) => ({
        name: `${method} ${route.path}`,
        status: (await send(method, fill(route.path))).status,
      })),
  );
  const refused = answers.filter(({ status }) => status !== WORK_BEGINS);
  expect(refused.toSorted((a, b) => a.name.localeCompare(b.name))).toStrictEqual([
    { name: "DELETE /api/connect/account", status: 403 },
    ...(kind === "browser"
      ? [
          { name: "DELETE /api/mcp-sign-in", status: 403 },
          { name: "DELETE /api/pairing-links/$id", status: 403 },
        ]
      : []),
    { name: "GET /api/connect", status: 403 },
    { name: "GET /api/connect/account", status: 403 },
    ...(kind === "browser"
      ? [
          { name: "GET /api/desktop-update", status: 403 },
          { name: "GET /api/mcp-sign-in", status: 403 },
        ]
      : []),
    { name: "GET /api/tailscale", status: 403 },
    { name: "POST /api/connect/account", status: 403 },
    ...(kind === "browser"
      ? [
          { name: "POST /api/desktop-update", status: 403 },
          { name: "POST /api/mcp-servers", status: 403 },
          { name: "POST /api/mcp-servers/$id/sign-in", status: 403 },
          { name: "POST /api/mcp-sign-in", status: 403 },
          { name: "POST /api/pairing-links", status: 403 },
        ]
      : []),
    { name: "PUT /api/connect", status: 403 },
    { name: "PUT /api/tailscale", status: 403 },
  ]);
});
