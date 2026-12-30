import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { parseBody, parseQuery, readJson } from "./response.ts";
import type { Session } from "#/lib/auth/index.ts";
import { runEffect, stopServices } from "#/lib/services.ts";
import { testSession } from "#/test/session.ts";
import { updateEntitySchema } from "@clanki/contracts/ontology/types";

let session: Session | null;
vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(session),
}));
beforeEach(() => {
  session = testSession;
});
afterEach(() => stopServices());

const toRequest = (body: unknown) =>
  new Request("http://localhost/api/entities", { method: "POST", body: JSON.stringify(body) });

describe("readJson", () => {
  it("refuses malformed JSON", async () => {
    const request = new Request("http://localhost/api/entities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });

    await expect(runEffect(readJson(request))).rejects.toMatchObject({
      message: "Request body must be valid JSON",
      code: "invalid_json",
      status: 400,
    });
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

    await expect(runEffect(readJson(request))).rejects.toMatchObject({ status: 401 });
  });
});

describe("parseBody", () => {
  it.each([
    ["a field that is missing", { addColumns: [] }, "name: Missing key"],
    [
      "a field that it does not know",
      { name: "book", addColumns: [{ name: "a", type: "text" }], drop: 1 },
      "drop: Unrecognized key",
    ],
    [
      "a value",
      { name: "book", addColumns: [{ name: "a", type: 1 }] },
      'addColumns.0.type: Expected "text" | "integer" | "real" | "boolean" | "date" | "datetime"',
    ],
    ["what the user chose", { name: "book", addColumns: [] }, "At least one change is required"],
  ])("says what is wrong with %s", async (_, body, message) => {
    await expect(runEffect(parseBody(toRequest(body), updateEntitySchema))).rejects.toMatchObject({
      message,
      code: "validation_error",
      status: 400,
    });
  });
});

describe("parseQuery", () => {
  const schema = Schema.Struct({ limit: Schema.FiniteFromString.check(Schema.isGreaterThan(0)) });

  it("refuses invalid query data", async () => {
    const parsing = runEffect(parseQuery(schema, new URLSearchParams("limit=-1")));
    await expect(parsing).rejects.toMatchObject({ code: "validation_error", status: 400 });
  });
});
