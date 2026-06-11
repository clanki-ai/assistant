import { describe, expect, it } from "vitest";

import { parseJsonBody } from "./response.ts";

describe("parseJsonBody", () => {
  it("returns parsed JSON for valid request bodies", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "person", columns: [] }),
    });

    const result = await parseJsonBody(request);

    expect(result).toEqual({
      ok: true,
      data: { name: "person", columns: [] },
    });
  });

  it("returns a 400 validation error for malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });

    const result = await parseJsonBody(request);

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("Expected malformed JSON to fail parsing");
    }

    expect(result.response.status).toBe(400);
    await expect(result.response.json()).resolves.toEqual({
      error: {
        code: "validation_error",
        message: "Invalid JSON in request body",
      },
    });
  });
});
