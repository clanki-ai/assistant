import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { stopServices } from "#/lib/services.ts";
import { testSession } from "#/test/session.ts";
import { setUpTestDatabase } from "@clanki/db/testing";

import { integrationsRoute } from "./integrations.ts";

let sender: AbortController;
const save = vi.fn<() => number>(() => 1);
vi.mock(import("#/lib/auth-session.ts"), () => ({
  getSessionFromRequest: () =>
    Effect.sync(() => {
      sender.abort();
      return testSession;
    }),
}));
vi.mock(import("@clanki/integrations/mail/mail-sync"), async (importOriginal) => ({
  ...(await importOriginal()),
  connectMailbox: () => Effect.delay(Effect.sync(save), "10 millis"),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");
setUpTestDatabase();

beforeEach(() => {
  sender = new AbortController();
});
afterEach(() => stopServices());

it("connects no mailbox when the sender left before that began", async () => {
  const request = new Request("http://localhost/api/integrations", {
    method: "POST",
    body: JSON.stringify({ type: "gmail", address: "ada@gmail.com", key: "abcdefghijklmnop" }),
    signal: sender.signal,
  });
  const response = await integrationsRoute.handle("POST", { request, params: {} });

  expect(response.status).toBe(503);
  expect(save).not.toHaveBeenCalled();
});
