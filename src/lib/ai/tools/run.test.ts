import { describe, expect, it } from "vitest";

import { OntologyError } from "#/lib/ontology/errors.ts";

import { runOntologyTool } from "./run.ts";

describe("runOntologyTool", () => {
  it("returns data on success", async () => {
    const result = await runOntologyTool(async () => [{ id: 1, name: "person" }]);

    expect(result).toEqual({
      data: [{ id: 1, name: "person" }],
    });
  });

  it("maps ontology errors to tool error payloads", async () => {
    const result = await runOntologyTool(async () => {
      throw new OntologyError("Entity already exists", "entity_exists", 409);
    });

    expect(result).toEqual({
      error: {
        code: "entity_exists",
        message: "Entity already exists",
      },
    });
  });

  it("maps unexpected errors to internal_error", async () => {
    const result = await runOntologyTool(async () => {
      throw new Error("boom");
    });

    expect(result).toEqual({
      error: {
        code: "internal_error",
        message: "An unexpected error occurred",
      },
    });
  });
});
