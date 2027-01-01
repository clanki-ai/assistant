import type { GenerateOptions } from "@clanki/providers";
import { createScriptedProvider } from "@clanki/providers/testing";
import { afterEach, assert, expect, it, vi } from "vite-plus/test";

import { setUpTestDatabase } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows } from "@clanki/ontology/rows";
import * as Effect from "effect/Effect";
import { captureError } from "#/lib/sentry/capture.ts";

import { runEffect, stopServices } from "#/lib/services.ts";
import { setUpTestHome } from "#/test/home.ts";

import { generateStructured } from "./generate.ts";

const look = vi.fn<(options: GenerateOptions) => Promise<unknown>>();
vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({
    runTurn: () => Promise.resolve(),
    generate: (options) => {
      switch (options.prompt) {
        case "look":
          return look(options);
        case "wait":
          return new Promise(() => {});
        default:
          return Promise.reject(new Error("no answer"));
      }
    },
  });
  return { ...(await importOriginal()), createProvider: () => provider };
});
vi.mock(import("#/lib/sentry/capture.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  captureError: vi.fn<typeof captureError>(),
}));
setUpTestHome();

setUpTestDatabase();

afterEach(() => stopServices());

it("reports a question that fails, but not one that is stopped", async () => {
  const stopping = new AbortController();
  const ask = (prompt: string) =>
    runEffect(
      generateStructured({
        modelChoice: { provider: "claude", model: null },
        systemPrompt: "",
        prompt,
        schema: {},
        tables: [],
      }),
      { signal: stopping.signal },
    );

  const waiting = ask("wait");
  await expect(ask("fail")).rejects.toMatchObject({ cause: { message: "no answer" } });
  expect(captureError).toHaveBeenCalledOnce();

  stopping.abort();
  await expect(waiting).rejects.toMatchObject({ code: "interrupted" });
  expect(captureError).toHaveBeenCalledOnce();
});

const refusal = (name: string): unknown =>
  expect.stringContaining(`The query may not read "${name}"`);

it("lets a step read the tables that it names, and tells it of no others", async () => {
  const columns = [{ name: "title", type: "text", required: false }] as const;
  await runEffect(createEntity({ name: "event", columns }));
  await runEffect(createEntity({ name: "diary", columns }));
  await runEffect(insertRows("event", [{ title: "Dentist" }]));
  await runEffect(insertRows("diary", [{ title: "Secret" }]));
  look.mockImplementationOnce(async ({ systemPrompt, tools = [] }) => {
    const [tool, ...others] = tools;
    assert(tool);
    const read = (sql: string) =>
      Effect.runPromise(
        tool
          .execute({ sql }, new AbortController().signal, "call-1")
          .pipe(Effect.catch(({ message }) => Effect.succeed(message))),
      );
    return {
      others,
      systemPrompt,
      event: await read("SELECT title FROM entity_event"),
      diary: await read("SELECT title FROM entity_diary"),
      join: await read("SELECT * FROM entity_event JOIN entity_diary USING (id)"),
      missing: await read("SELECT title FROM entity_missing"),
    };
  });

  const answer = await runEffect(
    generateStructured({
      modelChoice: { provider: "claude", model: null },
      systemPrompt: "Look.",
      prompt: "look",
      schema: {},
      tables: ["event"],
    }),
  );

  const prompt: unknown = expect.stringMatching(
    /^Look\.(?!.*diary).*"name":"event".*"name":"title"/s,
  );
  expect(answer).toStrictEqual({
    others: [],
    systemPrompt: prompt,
    event: [{ title: "Dentist" }],
    diary: refusal("entity_diary"),
    join: refusal("entity_diary"),
    missing: refusal("entity_missing"),
  });
});
