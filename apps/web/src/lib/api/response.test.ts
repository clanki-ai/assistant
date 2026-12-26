import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import {
  handleApiError,
  parseApiBody,
  parseApiQuery,
  parseJsonBody,
  runApiHandler,
} from "./response.ts";
import { AppError } from "@clanki/contracts/errors";

describe("parseJsonBody", () => {
  it("returns parsed JSON for valid bodies", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "people" }),
    });

    await expect(parseJsonBody(request)).resolves.toStrictEqual({ name: "people" });
  });

  it("throws AppError for malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });

    await expect(parseJsonBody(request)).rejects.toStrictEqual(
      new AppError("Request body must be valid JSON", "invalid_json", 400),
    );
  });
});

describe("parseApiBody", () => {
  const schema = z.object({ name: z.string() });

  it("returns parsed data for valid bodies", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "people" }),
    });

    await expect(parseApiBody(request, schema)).resolves.toStrictEqual({ name: "people" });
  });

  it("throws AppError for schema validation failures", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: 123 }),
    });

    await expect(parseApiBody(request, schema)).rejects.toMatchObject({
      code: "validation_error",
      status: 400,
    });
  });
});

describe("parseApiQuery", () => {
  const schema = z.object({ limit: z.coerce.number().int().positive().optional() });

  it("returns parsed query data", () => {
    expect(parseApiQuery(schema, { limit: "10" })).toStrictEqual({ limit: 10 });
  });

  it("throws AppError for invalid query data", () => {
    expect(() => parseApiQuery(schema, { limit: "-1" })).toThrow(
      expect.objectContaining({
        code: "validation_error",
        status: 400,
      }),
    );
  });
});

describe("runApiHandler", () => {
  it("returns the handler response on success", async () => {
    const response = await runApiHandler(() =>
      Promise.resolve(new Response("ok", { status: 200 })),
    );
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("ok");
  });

  it("maps thrown errors through handleApiError", async () => {
    const response = await runApiHandler(() =>
      Promise.reject(new AppError("Not found", "not_found", 404)),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toStrictEqual({
      error: { code: "not_found", message: "Not found" },
    });
  });

  it("passes through Response instances thrown by the handler", async () => {
    const response = await runApiHandler(() => {
      throw new Response("upstream", { status: 418 });
    });

    expect(response.status).toBe(418);
    await expect(response.text()).resolves.toBe("upstream");
  });
});

describe("handleApiError", () => {
  it("maps AppError to the correct API response", async () => {
    const response = handleApiError(
      new AppError("Request body must be valid JSON", "invalid_json", 400),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toStrictEqual({
      error: {
        code: "invalid_json",
        message: "Request body must be valid JSON",
      },
    });
  });
});
