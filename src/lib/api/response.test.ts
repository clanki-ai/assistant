import { describe, expect, it } from "vitest";

import { handleApiError, parseJsonBody } from "#/lib/api/response.ts";
import { OntologyError } from "#/lib/ontology/errors.ts";

describe("parseJsonBody", () => {
  it("returns parsed JSON for valid bodies", async () => {
    const request = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ name: "person" }),
      headers: { "Content-Type": "application/json" },
    });

    await expect(parseJsonBody(request)).resolves.toEqual({ name: "person" });
  });

  it("throws a validation OntologyError for malformed JSON", async () => {
    const request = new Request("http://localhost", {
      method: "POST",
      body: "{not-json",
      headers: { "Content-Type": "application/json" },
    });

    await expect(parseJsonBody(request)).rejects.toMatchObject({
      code: "validation_error",
      message: "Invalid JSON body",
      status: 400,
    });
  });
});

describe("handleApiError", () => {
  it("maps validation OntologyError to a 400 response", async () => {
    const response = handleApiError(
      new OntologyError("Invalid JSON body", "validation_error", 400),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "validation_error", message: "Invalid JSON body" },
    });
  });
});
