import { describe, expect, it } from "vite-plus/test";

import { parseJsonRecord } from "#/lib/zod/json.ts";

describe("parseJsonRecord", () => {
  it("parses valid JSON objects", () => {
    expect(parseJsonRecord('{"key":"value"}')).toStrictEqual({ key: "value" });
  });

  it("returns an empty object for malformed JSON", () => {
    expect(parseJsonRecord("{not-json")).toStrictEqual({});
  });

  it("returns an empty object when JSON is not a record", () => {
    expect(parseJsonRecord("[]")).toStrictEqual({});
    expect(parseJsonRecord('"string"')).toStrictEqual({});
    expect(parseJsonRecord("42")).toStrictEqual({});
  });
});
