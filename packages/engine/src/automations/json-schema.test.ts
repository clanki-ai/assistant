import { describe, expect, it } from "vite-plus/test";

import { LaterValue, readJsonSchema } from "./json-schema.ts";

const text = { type: "string" };

const find = (schema: Record<string, unknown>, value: unknown) =>
  readJsonSchema(schema).findProblem(value, "input");

describe("findProblem", () => {
  const optional = { anyOf: [{ type: "integer" }, { type: "null" }] };
  const issue = {
    type: "object",
    properties: {
      title: text,
      priority: optional,
      state: { enum: ["open", "done"] },
      labels: { type: "array", items: { $ref: "#/$defs/Label" } },
    },
    required: ["title"],
    additionalProperties: false,
    $defs: { Label: { type: "object", properties: { name: text }, required: ["name"] } },
  };

  it.each([
    [{}, "input.title is missing"],
    [{ title: 1 }, "input.title must be string, not integer"],
    [{ title: "a", priority: "high" }, "input.priority must be integer, not string"],
    [{ title: "a", state: "gone" }, 'input.state must be one of ["open","done"]'],
    [{ title: "a", labels: [{ name: "x" }, {}] }, "input.labels.1.name is missing"],
    [{ title: "a", other: 1 }, "input.other does not exist"],
    [{ title: "a", priority: null, state: "open", labels: [{ name: "x" }] }, null],
  ])("checks %j", (value, problem) => {
    expect(find(issue, value)).toBe(problem);
  });

  it("refuses a value of later only when its type can never fit", () => {
    const later = (type: "string" | "number" | "integer") =>
      find(
        { properties: { count: { type: "integer" } } },
        { count: new LaterValue("{{a}}", new Set([type])) },
      );

    expect(later("string")).toBe("input.count must be integer, not {{a}}, which is string");
    expect(later("number")).toBeNull();
    expect(
      find({ properties: { count: text } }, { count: new LaterValue("{{a}}", null) }),
    ).toBeNull();
  });

  it("ends for a schema that refers to itself", () => {
    const self = { $ref: "#" };
    expect(find({ anyOf: [self, self], allOf: [self, self] }, {})).toBeNull();
  });
});

describe("findTypes", () => {
  const { findTypes } = readJsonSchema({
    type: "object",
    properties: {
      issues: { type: "array", items: { $ref: "#/$defs/Issue" } },
      extra: { type: "object" },
    },
    $defs: { Issue: { type: "object", properties: { id: { type: ["string", "null"] } } } },
  });

  it.each([
    ["issues.0.id", new Set(["string", "null"])],
    ["issues.0.name", "nothing"],
    ["issues.first", "nothing"],
    ["issue", "nothing"],
    ["extra.anything", "unknown"],
  ])("finds what is at %s", (path, types) => {
    expect(findTypes(path.split("."))).toStrictEqual(types);
  });
});
