import { describe, expect, it } from "vitest";

import { parseJsonBody } from "./response.ts";

describe("parseJsonBody", () => {
  it("returns parsed data for valid JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      body: JSON.stringify({ name: "person", columns: [] }),
      headers: { "Content-Type": "application/json" },
    });

    const result = await parseJsonBody(request);

    expect(result).toEqual({ ok: true, data: { name: "person", columns: [] } });
  });

  it("returns a 400 validation error for malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      body: "{not json",
      headers: { "Content-Type": "application/json" },
    });

    const result = await parseJsonBody(request);

    expect(result).toEqual({
      ok: false,
      response: expect.any(Response),
    });

    if (result.ok) {
      throw new Error("expected malformed JSON to fail parsing");
    }

    expect(result.response.status).toBe(400);
    const body = await result.response.json();
    expect(body).toEqual({
      error: { code: "validation_error", message: "Invalid JSON in request body" },
    });
  });
});
