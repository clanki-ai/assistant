import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { parseApiBody, parseApiQuery, parseJsonBody, runApiHandler } from "./response.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { testSession } from "#/test/session.ts";
import { AppError } from "@clanki/contracts/errors";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Promise.resolve(session),
}));
beforeEach(() => {
  session = testSession;
});

describe("parseJsonBody", () => {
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

  it("refuses a body that ends after its session did", async () => {
    const body = new ReadableStream({
      pull(controller) {
        session = null;
        controller.enqueue(new TextEncoder().encode('{"name":"people"}'));
        controller.close();
      },
    });
    const init = { method: "POST", body, duplex: "half" };
    const request = new Request("http://localhost/api/entities", init);

    await expect(parseJsonBody(request)).rejects.toMatchObject({ status: 401 });
  });
});

describe("parseApiBody", () => {
  const schema = z.object({ name: z.string() });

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
