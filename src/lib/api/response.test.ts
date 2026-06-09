import { describe, expect, it } from "vitest";

import { OntologyError } from "#/lib/ontology/errors.ts";

import { handleApiError, parseJsonBody } from "./response.ts";

describe("parseJsonBody", () => {
  it("returns parsed JSON for valid bodies", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "people" }),
    });

    await expect(parseJsonBody(request)).resolves.toEqual({ name: "people" });
  });

  it("throws OntologyError with 400 for malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });

    await expect(parseJsonBody(request)).rejects.toMatchObject({
      name: "OntologyError",
      code: "invalid_json",
      status: 400,
      message: "Request body must be valid JSON",
    });
  });

  it("rethrows non-syntax errors", async () => {
    const request = {
      json: async () => {
        throw new TypeError("body is unusable");
      },
    } as unknown as Request;

    await expect(parseJsonBody(request)).rejects.toThrow(TypeError);
  });
});

describe("handleApiError", () => {
  it("maps invalid_json OntologyError to a 400 response", async () => {
    const error = new OntologyError("Request body must be valid JSON", "invalid_json", 400);
    const response = handleApiError(error);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "invalid_json",
        message: "Request body must be valid JSON",
      },
    });
  });
});
