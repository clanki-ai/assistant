import { createScriptedProvider } from "@clanki/providers/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { openTestDatabase } from "@clanki/db/testing";
import { captureError } from "#/lib/sentry/capture.ts";

import { runEffect, stopServices } from "#/lib/services.ts";

import { generateStructured } from "./generate.ts";
import { chooseAiProvider } from "./settings.ts";

vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: () => Promise.resolve(),
    generate: ({ prompt }) =>
      prompt === "wait" ? new Promise(() => {}) : Promise.reject(new Error("no answer")),
  });
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("#/lib/sentry/capture.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  captureError: vi.fn<typeof captureError>(),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");

let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeEach(async () => {
  database = await openTestDatabase();
  await runEffect(chooseAiProvider("claude"));
});
afterEach(async () => {
  await stopServices();
  database.dispose();
});

it("reports a question that fails, but not one that is stopped", async () => {
  const stopping = new AbortController();
  const ask = (prompt: string) =>
    runEffect(generateStructured({ systemPrompt: "", prompt, schema: {} }), {
      signal: stopping.signal,
    });

  const waiting = ask("wait");
  await expect(ask("fail")).rejects.toMatchObject({ cause: { message: "no answer" } });
  expect(captureError).toHaveBeenCalledOnce();

  stopping.abort();
  await expect(waiting).rejects.toMatchObject({ code: "interrupted" });
  expect(captureError).toHaveBeenCalledOnce();
});
