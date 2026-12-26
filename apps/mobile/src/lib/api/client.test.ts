import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { apiEvents, apiRequest } from "./client.ts";
import { defineApi, endpoint, noContent } from "@clanki/contracts/api/contract";

const request = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", request);

const server = { origin: "https://mac.example.ts.net", token: "a.b" };
const filmsApi = defineApi("/api/films", {
  GET: endpoint({ data: Schema.Array(Schema.String) }),
  DELETE: endpoint({ data: noContent }),
});
const load = () => apiRequest(server, filmsApi, "GET");

beforeEach(() => {
  vi.useFakeTimers();
  request.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

it("gives the data of an answer, also when there is nothing to tell", async () => {
  request.mockResolvedValueOnce(Response.json({ data: ["Alien"] }));
  await expect(load()).resolves.toStrictEqual(["Alien"]);

  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(apiRequest(server, filmsApi, "DELETE")).resolves.toBeUndefined();
});

it.each([
  ["what the server says", { error: { code: "gone", message: "No films" } }, 404, "gone"],
  ["data of another shape", { data: [1] }, 200, "unreadable"],
  ["an error of a proxy", { data: ["Alien"] }, 502, "unreadable"],
])("fails with %s", async (_name, body, status, code) => {
  request.mockResolvedValueOnce(Response.json(body, { status }));
  await expect(load()).rejects.toMatchObject({ code });
});

it("stops waiting for a server that does not answer", async () => {
  request.mockImplementationOnce(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  await Promise.all([
    expect(load()).rejects.toMatchObject({ code: "unreachable" }),
    vi.advanceTimersByTimeAsync(10_000),
  ]);
});

/** A stream of the server that gives these chunks and then ends, or stays open. */
function respondWithChunks(chunks: Uint8Array[], { isOpen = false } = {}) {
  request.mockImplementationOnce((_url, init) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        if (!isOpen) {
          controller.close();
        }
        init?.signal?.addEventListener("abort", () => {
          if (isOpen) {
            controller.error(new Error("aborted"));
          }
        });
      },
    });
    return Promise.resolve(new Response(body));
  });
}

async function follow() {
  const events: string[] = [];
  const { signal } = new AbortController();
  for await (const event of apiEvents(server, "/api/films/events", Schema.String, signal)) {
    events.push(event);
  }
  return events;
}

it("reads events however the network cuts them", async () => {
  const bytes = new TextEncoder().encode(':\n\ndata: "Amélie"\n\ndata: "Alien"\n\n');
  respondWithChunks(Array.from(bytes, (byte) => Uint8Array.of(byte)));
  await expect(follow()).resolves.toStrictEqual(["Amélie", "Alien"]);
});

it("opens no stream for a screen that is gone, and ends a request with its screen", async () => {
  const gone = new AbortController();
  request.mockImplementationOnce(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const loading = apiRequest(server, filmsApi, "GET", { signal: gone.signal });
  gone.abort();
  await expect(loading).rejects.toMatchObject({ code: "unreachable" });

  const events = apiEvents(server, "/api/films/events", Schema.String, gone.signal);
  await expect(events.next()).resolves.toStrictEqual({ done: true, value: undefined });
  expect(request).toHaveBeenCalledOnce();
});

it("ends a stream that went silent", async () => {
  respondWithChunks([new TextEncoder().encode('data: "Alien"\n\n')], { isOpen: true });
  await Promise.all([
    expect(follow()).rejects.toMatchObject({ code: "unreachable" }),
    vi.advanceTimersByTimeAsync(45_000),
  ]);
});

it("says why the server refuses a stream", async () => {
  request.mockResolvedValueOnce(
    Response.json({ error: { code: "unauthorized", message: "Sign in" } }, { status: 401 }),
  );
  await expect(follow()).rejects.toMatchObject({ code: "unauthorized" });
});
