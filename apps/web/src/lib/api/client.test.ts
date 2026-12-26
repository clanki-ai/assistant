import { afterEach, expect, it, vi } from "vite-plus/test";

import { entitiesApi, sessionApi } from "@clanki/contracts/api/endpoints";
import { apiRequest } from "./client.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("explains that the server did not answer", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(apiRequest(entitiesApi, "GET")).rejects.toMatchObject({
    code: "unreachable",
    message: "The server did not answer. Check that Clanki is running.",
  });
});

it("explains an answer that is not from the API, such as the error page of a proxy", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("<h1>Bad gateway</h1>", { status: 502 })),
  );
  await expect(apiRequest(entitiesApi, "GET")).rejects.toMatchObject({
    code: "unreadable",
  });
});

it("explains an answer without a field that the page needs", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ data: [{ id: 1 }] })));
  await expect(apiRequest(entitiesApi, "GET")).rejects.toMatchObject({ code: "unreadable" });
});

it("accepts an empty answer where the contract has one", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  await expect(apiRequest(sessionApi, "DELETE")).resolves.toBeUndefined();
});

it("leaves an aborted request as it is", async () => {
  const aborted = new DOMException("Aborted", "AbortError");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(aborted));
  await expect(apiRequest(entitiesApi, "GET")).rejects.toBe(aborted);
});
