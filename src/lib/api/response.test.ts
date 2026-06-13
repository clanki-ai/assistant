import { describe, expect, it } from "vitest";

import { handleApiError, parseJsonBody } from "./response.ts";
import { OntologyError } from "#/lib/ontology/errors.ts";

describe("parseJsonBody", () => {
  it("returns parsed JSON for valid bodies", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "people" }),
    });

    await expect(parseJsonBody(request)).resolves.toEqual({ name: "people" });
  });

  it("throws OntologyError for malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });

    await expect(parseJsonBody(request)).rejects.toEqual(
      new OntologyError("Request body must be valid JSON", "invalid_json", 400),
    );
  });
});

describe("handleApiError", () => {
  it("maps OntologyError to the correct API response", async () => {
    const response = handleApiError(
      new OntologyError("Request body must be valid JSON", "invalid_json", 400),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "invalid_json",
        message: "Request body must be valid JSON",
      },
    });
  });
});
