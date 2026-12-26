import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createTestUser, openTestDatabase } from "@clanki/db/testing";

import { runEffect, stopServices } from "./services.ts";
import { getSessionFromRequest } from "./auth-session.ts";
import { formatSessionCookie } from "./auth/cookie.ts";
import { createSession, type Session } from "./auth/sessions.ts";

const URL_OF_SERVER = "http://127.0.0.1:3000/api/entities";
vi.stubEnv("CLANKI_HOME", "/nonexistent");

let database: Awaited<ReturnType<typeof openTestDatabase>>;
beforeEach(async () => {
  database = await openTestDatabase();
  await createTestUser(database.db);
});
afterEach(async () => {
  await stopServices();
  database.dispose();
});

const open = (kind: Session["kind"]) => runEffect(createSession(kind));
const toCookie = (token: string) =>
  formatSessionCookie(new Request(URL_OF_SERVER), [], token).replace(/;.*/, "");
const getKind = async (headers: Record<string, string>) =>
  (await runEffect(getSessionFromRequest(new Request(URL_OF_SERVER, { headers }))))?.kind;

it.each(["browser", "desktop"] as const)(
  "takes the token of a %s only as a cookie",
  async (kind) => {
    const token = await open(kind);
    expect(await getKind({ cookie: toCookie(token) })).toBe(kind);
    expect(await getKind({ authorization: `Bearer ${token}` })).toBeUndefined();
  },
);

it("takes the token of the phone app only as a bearer token", async () => {
  const token = await open("app");
  expect(await getKind({ authorization: `Bearer ${token}` })).toBe("app");
  expect(await getKind({ cookie: toCookie(token) })).toBeUndefined();
});

it.each(["Bearer wrong", "Bearer ", "Basic YTpi", ""])(
  "does not fall back to the cookie when the authorization is %j",
  async (authorization) => {
    const cookie = toCookie(await open("desktop"));
    expect(await getKind({ authorization, cookie })).toBeUndefined();
  },
);
