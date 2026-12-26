import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { defineApi, endpoint, notJson } from "@clanki/contracts/api/contract";
import { apiSuccess } from "#/lib/api/response.ts";
import { testSession } from "#/test/session.ts";

import { createApp } from "./app.ts";
import { defineRoute } from "./route.ts";

const getSession = vi.fn<() => Promise<typeof testSession | null>>();
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.promise(() => getSession()),
}));

const answer = (data: unknown) => Promise.resolve(apiSuccess(data));
const GET = endpoint({ data: Schema.Unknown });
const cancel = vi.fn<() => void>();
const ticketSchema = Schema.Struct({
  seats: Schema.fromJsonString(Schema.Array(Schema.Finite)),
  pages: Schema.Int,
});
const app = createApp([
  defineRoute(defineApi("/api/films/$id", { GET, DELETE: GET }), {
    GET: ({ params }) => answer(params.id),
    DELETE: () => answer("deleted"),
  }),
  defineRoute(defineApi("/api/films/newest", { GET }), { GET: () => answer("the newest") }),
  defineRoute(defineApi("/api/films/$id/actors/$actor", { GET }), {
    GET: ({ params }) => answer(params),
  }),
  defineRoute(defineApi("/api/session", { GET }), { GET: () => answer("open to all") }),
  defineRoute(defineApi("/api/tickets/$pages", { GET: endpoint({ data: ticketSchema }) }), {
    GET: ({ params }) => {
      const ticket = { seats: [1, 2], pages: Number(params.pages), secret: "a.b" };
      return Promise.resolve(apiSuccess(ticket));
    },
  }),
  defineRoute(defineApi("/api/events", { GET: endpoint({ data: notJson }) }), {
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

  it("answers what the schema of the endpoint says, and nothing else", async () => {
    const response = await ask("/api/tickets/3");
    expect(await response?.json()).toStrictEqual({ data: { seats: "[1,2]", pages: 3 } });

    const refusal = await ask("/api/tickets/1.5");
    expect(refusal?.status).toBe(500);
    expect(await refusal?.text()).not.toContain("a.b");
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
