import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { parseApiBody, parseApiQuery, parseJsonBody, runApiHandler } from "./response.ts";
import type { Session } from "#/lib/auth/sessions.ts";
import { testSession } from "#/test/session.ts";
import { createAutomationSchema } from "@clanki/contracts/automations/types";
import { AppError } from "@clanki/contracts/errors";
import { updateEntitySchema } from "@clanki/contracts/ontology/types";

let session: Session | null;
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () => Effect.succeed(session),
}));
beforeEach(() => {
  session = testSession;
});

const toRequest = (body: unknown) =>
  new Request("http://localhost/api/entities", { method: "POST", body: JSON.stringify(body) });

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
  const trigger = { type: "row.created", entity: "book" };
  const mail = { name: "Mail", definition: { version: 1, trigger, steps: [{ type: "mail" }] } };

  it.each([
    ["a field that is missing", { name: "book" }, "addColumns: Missing key"],
    [
      "a field that it does not know",
      { name: "book", addColumns: [{ name: "a", type: "text" }], drop: 1 },
      "drop: Unrecognized key",
    ],
    [
      "a value",
      { name: "book", addColumns: [{ name: "a", type: 1 }] },
      'addColumns.0.type: Expected "text" | "integer" | "real" | "boolean"',
    ],
    // Our own words are for the user, who does not know the names of fields.
    ["what the user chose", { name: "book", addColumns: [] }, "At least one column is required"],
  ])("says what is wrong with %s", async (_, body, message) => {
    await expect(parseApiBody(toRequest(body), updateEntitySchema)).rejects.toStrictEqual(
      new AppError(message, "validation_error", 400),
    );
  });

  it("says which kinds of an object it knows", async () => {
    await expect(parseApiBody(toRequest(mail), createAutomationSchema)).rejects.toThrow(
      'definition.steps.0: Expected "type" to be "run_agent" | "insert_row" | "update_row" | "upsert_row" | "webhook"',
    );
  });
});

describe("parseApiQuery", () => {
  const schema = Schema.Struct({ limit: Schema.FiniteFromString.check(Schema.isGreaterThan(0)) });

  it("throws AppError for invalid query data", () => {
    expect(() => parseApiQuery(schema, new URLSearchParams("limit=-1"))).toThrow(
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
});
