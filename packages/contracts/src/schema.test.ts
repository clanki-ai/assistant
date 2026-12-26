import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { recordOf, recordWith, strictStruct, withDefault } from "./schema.ts";

describe("strictStruct", () => {
  const accepts = Schema.is(
    strictStruct({ isOn: Schema.Boolean, column: Schema.Struct({ name: Schema.String }) }),
  );

  it("refuses a field it does not know, but only its own", () => {
    expect(accepts({ isOn: true, column: { name: "a" } })).toBe(true);
    expect(accepts({ isOn: true, column: { name: "a" }, extra: 1 })).toBe(false);
    expect(accepts({ isOn: true, column: { name: "a", extra: 1 } })).toBe(true);
  });

  it("refuses fields that every object inherits", () => {
    const column = { name: "a" };
    expect(accepts({ isOn: true, column, toString: 1 })).toBe(false);
    expect(accepts(JSON.parse('{"isOn":true,"column":{"name":"a"},"__proto__":{}}'))).toBe(false);
  });
});

it("fills in a default only for a field that is left out", () => {
  const parse = Schema.decodeUnknownSync(
    Schema.Struct({ isOn: withDefault(Schema.Boolean, false) }),
  );

  expect(parse({})).toStrictEqual({ isOn: false });
  expect(() => parse({ isOn: null })).toThrow("Expected boolean");
});

it.each([
  { name: "recordOf", parse: Schema.decodeUnknownSync(recordOf(Schema.Unknown)) },
  {
    name: "recordWith",
    parse: Schema.decodeUnknownSync(recordWith({ name: Schema.String }, Schema.Unknown)),
  },
])("leaves __proto__ out of an object with any names: $name", ({ parse }) => {
  const parsed = parse(JSON.parse('{"__proto__":{"isAdmin":true},"name":"a"}'));

  expect(Object.keys(parsed)).toStrictEqual(["name"]);
  expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
});
