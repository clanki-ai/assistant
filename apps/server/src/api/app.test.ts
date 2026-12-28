import * as Effect from "effect/Effect";
import { describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { defineApi, notJson, readEndpoint } from "@clanki/contracts/api/contract";
import { API_VERSION, API_VERSION_HEADER } from "@clanki/contracts/api/schemas";
import { apiSuccess } from "#/lib/api/response.ts";
import { testSession } from "#/test/session.ts";

import { createApp } from "./app.ts";
import { defineRoute } from "./route.ts";

const getSession = vi.fn<() => typeof testSession | null>(() => testSession);
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(getSession()),
}));

const answer = (data: unknown) => Promise.resolve(apiSuccess(data));
const GET = readEndpoint({ data: Schema.Unknown, topics: "none" });
const cancel = vi.fn<() => void>();
const ticketSchema = Schema.Struct({
  seats: Schema.fromJsonString(Schema.Array(Schema.Finite)),
  pages: Schema.Int,
});
const app = createApp([
  defineRoute(defineApi("/api/films/$id", { GET }), {
    GET: ({ params }) => answer(params.id),
  }),
  defineRoute(defineApi("/api/films/$id/actors/$actor", { GET }), {
    GET: ({ params }) => answer(params),
  }),
  defineRoute(
    defineApi("/api/tickets/$pages", { GET: readEndpoint({ data: ticketSchema, topics: "none" }) }),
    {
      GET: ({ params }) => {
        const ticket = { seats: [1, 2], pages: Number(params.pages), secret: "a.b" };
        return Promise.resolve(apiSuccess(ticket));
      },
    },
  ),
  defineRoute(defineApi("/api/events", { GET: readEndpoint({ data: notJson, topics: "none" }) }), {
    GET: () =>
      Promise.resolve(
        new Response(new ReadableStream({ cancel }), { headers: { "x-kind": "events" } }),
      ),
  }),
]);
const ask = (path: string, method = "GET") =>
  app(new Request(`http://127.0.0.1:3000${path}`, { method }));

describe("an API path", () => {
  it.each([
    ["/api/films/Alien", "Alien"],
    ["/API/Films/Alien", "Alien"],
    ["/%61pi/f%69lms/Alien", "Alien"],
    ["/api/films/Alien/", "Alien"],
    ["/api/films/a%2Fb%2520c", "a/b%20c"],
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

  it.each(["/api/films", "/api/films//", "/api/films/1/actors", "/api/films/%E0"])(
    "%s leads to no route",
    async (path) => {
      expect((await ask(path))?.status).toBe(404);
    },
  );
});

it.each(["/api/films/Alien", "/api/events", "/api/nothing"])(
  "says at %s which version the API has",
  async (path) => {
    const response = await ask(path);
    expect(response?.headers.get(API_VERSION_HEADER)).toBe(String(API_VERSION));
  },
);

it("answers HEAD like GET, and stops what GET would send", async () => {
  const response = await ask("/api/events", "HEAD");
  expect(response?.headers.get("x-kind")).toBe("events");
  expect(response?.body).toBeNull();
  expect(cancel).toHaveBeenCalledOnce();
});

it("needs a session, also for a route that does not check it", async () => {
  getSession.mockReturnValueOnce(null);
  expect((await ask("/api/films/1"))?.status).toBe(401);
});
