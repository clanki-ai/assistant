import { describe, expect, it } from "vitest";

import { OntologyError } from "#/lib/ontology/errors.ts";

import { handleApiError, parseRequestJson } from "./response.ts";

describe("parseRequestJson", () => {
  it("returns parsed JSON for a valid body", async () => {
    const request = new Request("http://test", {
      method: "POST",
      body: '{"name":"test"}',
      headers: { "Content-Type": "application/json" },
    });

    await expect(parseRequestJson(request)).resolves.toEqual({ name: "test" });
  });

  it("throws OntologyError for invalid JSON", async () => {
    const request = new Request("http://test", {
      method: "POST",
      body: "{invalid",
      headers: { "Content-Type": "application/json" },
    });

    await expect(parseRequestJson(request)).rejects.toMatchObject({
      code: "validation_error",
      status: 400,
      message: "Invalid JSON body",
    });
  });
});

describe("handleApiError", () => {
  it("maps OntologyError to a 4xx response", async () => {
    const response = handleApiError(
      new OntologyError("Invalid JSON body", "validation_error", 400),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "validation_error", message: "Invalid JSON body" },
    });
  });
});
