import { beforeEach, expect, it, vi } from "vite-plus/test";

import { isProtectedApiPath } from "#/lib/auth-policy.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { testSession } from "#/test/session.ts";

import { createApp } from "./app.ts";
import { routes } from "./routes.ts";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Promise.resolve(session),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");
beforeEach(() => {
  session = null;
});

const app = createApp(routes);
const isProtected = ({ path }: { path: string }) => isProtectedApiPath(path);
const createRequest = (method: string, path: string) =>
  new Request(`http://127.0.0.1:3000${path.replaceAll(/\$\w+/g, "1")}`, { method });

it("leaves only the session itself open", () => {
  const open = routes.filter((route) => !isProtected(route));
  expect(open.map(({ path }) => path)).toStrictEqual(["/api/session"]);
});

it.each(
  routes
    .filter((route) => isProtected(route))
    .flatMap((route) => route.methods.map((method) => ({ route, method }))),
)(
  "$method $route.path needs a session, in the app and in its handler",
  async ({ route, method }) => {
    const request = createRequest(method, route.path);
    const names = route.path.split("/").filter((segment) => segment.startsWith("$"));
    const params = Object.fromEntries(names.map((name) => [name.slice(1), "1"]));

    expect((await app(request))?.status).toBe(401);
    // No database is open, so a handler that does anything first fails in another way.
    expect((await route.handle(method, { request, params })).status).toBe(401);
  },
);

it.each([
  ["PUT", "/api/phone-address"],
  ["POST", "/api/pairing-links"],
  ["DELETE", "/api/pairing-links/$id"],
])("%s %s needs the session of the desktop app", async (method, path) => {
  session = { ...testSession, kind: "browser" };
  expect((await app(createRequest(method, path)))?.status).toBe(403);
});
