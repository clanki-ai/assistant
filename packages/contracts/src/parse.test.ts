import { expect, it } from "vite-plus/test";

import { parseJsonRecord } from "./parse.ts";

it("reads a JSON object, and gives an empty one for anything else", () => {
  expect(parseJsonRecord('{"key":"value"}')).toStrictEqual({ key: "value" });
  expect(parseJsonRecord("{not-json")).toStrictEqual({});
  expect(parseJsonRecord("[]")).toStrictEqual({});
  expect(parseJsonRecord('"string"')).toStrictEqual({});
  expect(parseJsonRecord("42")).toStrictEqual({});
});
