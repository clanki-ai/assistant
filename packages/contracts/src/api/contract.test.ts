import { expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { buildPath, buildRequest, defineApi, endpoint, readEndpoint } from "./contract.ts";

const query = Schema.Struct({
  sort: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.FiniteFromString),
});
const actorsApi = defineApi("/api/films/$film/actors", {
  GET: readEndpoint({ query, data: Schema.Unknown, topics: "none" }),
  POST: endpoint({ body: Schema.Struct({ name: Schema.String }), data: Schema.Unknown }),
});

it("keeps a parameter within its own part of the address", () => {
  expect(buildPath(actorsApi.path, { film: "a/b?c" })).toBe("/api/films/a%2Fb%3Fc/actors");
});

it("refuses an empty parameter, which would lead to another address", () => {
  expect(() => buildPath(actorsApi.path, { film: "" })).toThrow("$film");
});

it("puts a query in the address, without what is left out", () => {
  const input = { params: { film: "1" }, query: { sort: undefined, limit: "5" } };
  expect(buildRequest(actorsApi, "GET", input)).toStrictEqual({
    path: "/api/films/1/actors?limit=5",
    init: { method: "GET" },
    topics: [],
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
