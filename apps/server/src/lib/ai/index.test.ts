import { once } from "node:events";

import { createScriptedProvider } from "@clanki/providers/testing";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { openTestDatabase } from "@clanki/db/testing";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { generateStructured } from "./index.ts";
import { chooseAiProvider } from "./settings.ts";

vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: () => Promise.resolve(),
    generate: async ({ prompt, signal }) => {
      if (signal && prompt === "wait") {
        await once(signal, "abort");
      }
      throw new Error("no answer");
    },
  });
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("#/lib/sentry/capture.ts"), () => ({
  captureUnexpectedError: vi.fn<typeof captureUnexpectedError>(),
}));
vi.stubEnv("CLANKI_HOME", "/nonexistent");

let database: Awaited<ReturnType<typeof openTestDatabase>>;

beforeEach(async () => {
  database = await openTestDatabase();
  await chooseAiProvider("claude");
});
afterEach(() => database.dispose());

it("reports a question that fails, but not one that is stopped", async () => {
  const stopping = new AbortController();
  const ask = (prompt: string) =>
    generateStructured({ systemPrompt: "", prompt, schema: {}, signal: stopping.signal });

  const waiting = ask("wait");
  await expect(ask("fail")).rejects.toThrow("no answer");
  expect(captureUnexpectedError).toHaveBeenCalledOnce();

  stopping.abort();
  await expect(waiting).rejects.toThrow("no answer");
  expect(captureUnexpectedError).toHaveBeenCalledOnce();
});
