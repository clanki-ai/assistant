import { createScriptedProvider } from "@clanki/providers/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setUpTestDatabase } from "@clanki/db/testing";
import { captureError } from "#/lib/sentry/capture.ts";

import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { generateStructured } from "./generate.ts";
import { chooseModel } from "./settings.ts";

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
setUpTestHome();

setUpTestDatabase();

beforeEach(async () => {
  await runEffect(chooseModel("automation", { provider: "claude", model: null }));
});
afterEach(() => stopServices());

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
