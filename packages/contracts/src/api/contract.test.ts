import { expect, it } from "vite-plus/test";
import { z } from "zod";

import { buildPath, buildRequest, defineApi, endpoint } from "./contract.ts";

const query = z.object({
  sort: z.string().optional(),
  limit: z.coerce.number<number>().optional(),
});
const actorsApi = defineApi("/api/films/$film/actors", {
  GET: endpoint({ query, data: z.unknown() }),
  POST: endpoint({ body: z.object({ name: z.string() }), data: z.unknown() }),
});

it("keeps a parameter within its own part of the address", () => {
  expect(buildPath(actorsApi.path, { film: "a/b?c" })).toBe("/api/films/a%2Fb%3Fc/actors");
});

it("refuses an empty parameter, which would lead to another address", () => {
  expect(() => buildPath(actorsApi.path, { film: "" })).toThrow("$film");
});

it("puts a query in the address, without what is left out", () => {
  const input = { params: { film: "1" }, query: { sort: undefined, limit: 5 } };
  expect(buildRequest(actorsApi, "GET", input)).toStrictEqual({
    path: "/api/films/1/actors?limit=5",
    init: { method: "GET" },
  });
});

it("sends a body as JSON", () => {
  const input = { params: { film: "1" }, body: { name: "Ripley" } };
  expect(buildRequest(actorsApi, "POST", input).init).toStrictEqual({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"name":"Ripley"}',
  });
});
