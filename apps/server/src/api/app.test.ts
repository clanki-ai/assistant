import * as Effect from "effect/Effect";
import { describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { defineApi, notJson, readEndpoint } from "@clanki/contracts/api/contract";
import { testSession } from "#/test/session.ts";

import { createApp } from "./app.ts";
import { defineRoute } from "./route.ts";

const getSession = vi.fn<() => typeof testSession | null>(() => testSession);
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(getSession()),
}));

const GET = readEndpoint({ data: Schema.Unknown, topics: "none" });
const cancel = vi.fn<() => void>();
const ticketSchema = Schema.Struct({
  seats: Schema.fromJsonString(Schema.Array(Schema.Finite)),
  pages: Schema.Int,
});
const app = createApp([
  defineRoute(defineApi("/api/films/$id", { GET }), {
    GET: ({ params }) => Effect.succeed(params.id),
  }),
  defineRoute(defineApi("/api/films/$id/actors/$actor", { GET }), {
    GET: ({ params }) => Effect.succeed(params),
  }),
  defineRoute(
    defineApi("/api/tickets/$pages", { GET: readEndpoint({ data: ticketSchema, topics: "none" }) }),
    {
      GET: ({ params }) => {
        const ticket = { seats: [1, 2], pages: Number(params.pages), secret: "a.b" };
        return Effect.succeed(ticket);
      },
    },
  ),
  defineRoute(defineApi("/api/seats/$row", { GET }, { row: "row number" }), {
    GET: ({ params }) => Effect.succeed(params),
  }),
  defineRoute(defineApi("/api/events", { GET: readEndpoint({ data: notJson, topics: "none" }) }), {
    GET: () =>
      Effect.succeed(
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

  it("has a number where the contract says so, and refuses anything else", async () => {
    expect(await (await ask("/api/seats/7"))?.json()).toStrictEqual({ data: { row: 7 } });

    const refusals = await Promise.all(
      ["0", "-1", "abc", "1.5", "42abc"].map((row) => ask(`/api/seats/${row}`)),
    );
    for (const refusal of refusals) {
      expect(refusal?.status).toBe(400);
      expect(await refusal?.json()).toStrictEqual({
        error: { code: "validation_error", message: "Invalid row number" },
      });
    }
  });

  it.each(["/api/films", "/api/films//", "/api/films/1/actors", "/api/films/%E0"])(
    "%s leads to no route",
    async (path) => {
      expect((await ask(path))?.status).toBe(404);
    },
  );
});

it("answers HEAD like GET, and stops what GET would send", async () => {
  const response = await ask("/api/events", "HEAD");
  expect(response?.headers.get("x-kind")).toBe("events");
  expect(response?.body).toBeNull();
  expect(cancel).toHaveBeenCalledOnce();
});

it("needs a session, also for a route that `auth-policy.ts` does not name", async () => {
  getSession.mockReturnValueOnce(null);
  expect((await ask("/api/films/1"))?.status).toBe(401);
});
