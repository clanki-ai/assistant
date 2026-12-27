import { readFileSync, writeFileSync } from "node:fs";

import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";

import { setUpTestHome } from "#/test/home.ts";

import { loadSettings, updateSettings } from "./settings.ts";

const { settingsFile } = setUpTestHome();
const load = () => Effect.runPromise(loadSettings);
const readFile = (): unknown => JSON.parse(readFileSync(settingsFile, "utf8"));

const DEFAULTS = { ai: { defaultProvider: null, providers: {} } };

it("has defaults without a file, and writes only what differs from them", async () => {
  expect(await load()).toStrictEqual(DEFAULTS);

  const providers = { claude: { models: { chat: "opus", automation: null } } };
  const changed = { ai: { defaultProvider: "claude" as const, providers } };
  await Effect.runPromise(updateSettings(() => changed));
  expect(readFile()).toStrictEqual({
    ai: { defaultProvider: "claude", providers: { claude: { models: { chat: "opus" } } } },
  });
  expect(await load()).toStrictEqual(changed);

  await Effect.runPromise(updateSettings(() => DEFAULTS));
  expect(readFile()).toStrictEqual({});
});

it("keeps what the owner edited meanwhile", async () => {
  await load();
  writeFileSync(
    settingsFile,
    '{ "ai": { "providers": { "grok": { "models": { "chat": "grok-4" } } } } }',
  );
  await Effect.runPromise(
    updateSettings(({ ai }) => ({ ai: { ...ai, defaultProvider: "claude" } })),
  );

  expect(readFile()).toStrictEqual({
    ai: { defaultProvider: "claude", providers: { grok: { models: { chat: "grok-4" } } } },
  });
});

it.each([
  ["{", /not valid JSON/],
  ["", /not valid JSON/],
  ["[]", /Expected object/],
  ['{ "ia": {} }', /ia/],
  ['{ "ai": { "providers": { "claude": { "models": { "chat": 1 } } } } }', /claude\.models\.chat/],
  ['{ "ai": { "defaultProvider": "x" } }', /ai\.defaultProvider: Unknown provider/],
  ['{ "ai": { "providers": { "x": {} } } }', /ai\.providers: Unknown provider "x"/],
])("refuses %s, says why, and does not overwrite it", async (content, problem) => {
  writeFileSync(settingsFile, content);

  await expect(load()).rejects.toThrow(settingsFile);
  await expect(load()).rejects.toThrow(problem);
  await expect(Effect.runPromise(updateSettings((settings) => settings))).rejects.toThrow(problem);
  expect(readFileSync(settingsFile, "utf8")).toBe(content);
});
