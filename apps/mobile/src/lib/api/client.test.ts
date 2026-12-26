import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { apiRequest } from "./client.ts";

const request = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", request);

const server = { origin: "https://mac.example.ts.net", token: "a.b" };
const load = () => apiRequest(server, "/api/films", z.array(z.string()));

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
  await expect(apiRequest(server, "/api/session", z.unknown())).resolves.toBeNull();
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
