import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { apiSuccess } from "#/lib/api/response.ts";
import { testSession } from "#/test/session.ts";

import { createApp } from "./app.ts";
import { defineRoute } from "./route.ts";

const getSession = vi.fn<() => Promise<typeof testSession | null>>();
vi.mock(import("#/lib/auth-session.ts"), () => ({ getSessionFromRequest: () => getSession() }));

const answer = (data: unknown) => Promise.resolve(apiSuccess(data));
const cancel = vi.fn<() => void>();
const app = createApp([
  defineRoute("/api/films/$id", {
    GET: ({ params }) => answer(params.id),
    DELETE: () => answer("deleted"),
  }),
  defineRoute("/api/films/newest", { GET: () => answer("the newest") }),
  defineRoute("/api/films/$id/actors/$actor", { GET: ({ params }) => answer(params) }),
  defineRoute("/api/session", { GET: () => answer("open to all") }),
  defineRoute("/api/events", {
    GET: () =>
      Promise.resolve(
        new Response(new ReadableStream({ cancel }), { headers: { "x-kind": "events" } }),
      ),
  }),
]);
const ask = (path: string, method = "GET") =>
  app(new Request(`http://127.0.0.1:3000${path}`, { method }));

beforeEach(() => {
  getSession.mockResolvedValue(testSession);
});

describe("an API path", () => {
  it.each([
    ["/api/films/Alien", "Alien"],
    ["/API/Films/Alien", "Alien"],
    ["/%61pi/f%69lms/Alien", "Alien"],
    ["/api/films/Alien/", "Alien"],
    ["/api/films/a%2Fb%2520c", "a/b%20c"],
    ["/api/films/newest", "the newest"],
    ["/api/films/1/actors/2", { id: "1", actor: "2" }],
  ])("%s leads to its route", async (path, data) => {
    expect(await (await ask(path))?.json()).toStrictEqual({ data });
  });

  it.each([
    "/api/films",
    "/api/films//",
    "/api//films/1",
    "//api/films/1",
    "/api%2Ffilms/1",
    "/%2561pi/films/1",
    "/api/films/1/actors",
    "/api/films/%E0",
  ])("%s leads to no route", async (path) => {
    expect((await ask(path))?.status).toBe(404);
  });
});

it("answers only the methods of a route", async () => {
  expect((await ask("/api/films/1", "DELETE"))?.status).toBe(200);
  expect((await ask("/api/films/1", "POST"))?.status).toBe(405);
});

it("answers HEAD like GET, and stops what GET would send", async () => {
  const response = await ask("/api/events", "HEAD");
  expect(response?.headers.get("x-kind")).toBe("events");
  expect(response?.body).toBeNull();
  expect(cancel).toHaveBeenCalledOnce();
});

it("needs a session for everything but the session itself", async () => {
  getSession.mockResolvedValue(null);
  const paths = ["/api/films/1", "/API/films/1", "//api/films/1", "/api%2Fsession", "/api/nope"];
  const statuses = await Promise.all(paths.map(async (path) => (await ask(path))?.status));
  expect(statuses).toStrictEqual(paths.map(() => 401));
  expect((await ask("/api/session"))?.status).toBe(200);
  expect(await ask("/connect")).toBeNull();
});
