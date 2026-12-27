import { readFileSync, writeFileSync } from "node:fs";

import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";

import { setUpTestHome } from "#/test/home.ts";

import { loadSettings, updateSettings } from "./settings.ts";

const { settingsFile } = setUpTestHome();
const load = () => Effect.runPromise(loadSettings);
const readFile = (): unknown => JSON.parse(readFileSync(settingsFile, "utf8"));

const DEFAULTS = { ai: { chat: null, automation: null } };

it("has defaults without a file, and writes only what differs from them", async () => {
  expect(await load()).toStrictEqual(DEFAULTS);

  const changed = { ai: { chat: { provider: "claude" as const, model: null }, automation: null } };
  await Effect.runPromise(updateSettings(() => changed));
  expect(readFile()).toStrictEqual({ ai: { chat: { provider: "claude" } } });
  expect(await load()).toStrictEqual(changed);

  await Effect.runPromise(updateSettings(() => DEFAULTS));
  expect(readFile()).toStrictEqual({});
});

it("keeps what the owner edited meanwhile", async () => {
  await load();
  writeFileSync(settingsFile, '{ "ai": { "automation": { "provider": "grok", "model": "x" } } }');
  await Effect.runPromise(
    updateSettings(({ ai }) => ({ ai: { ...ai, chat: { provider: "claude", model: "opus" } } })),
  );

  expect(readFile()).toStrictEqual({
    ai: {
      chat: { provider: "claude", model: "opus" },
      automation: { provider: "grok", model: "x" },
    },
  });
});

it.each([
  ["{", /not valid JSON/],
  ["", /not valid JSON/],
  ["[]", /Expected object/],
  ['{ "ia": {} }', /ia/],
  ['{ "ai": { "chat": { "provider": "claude", "model": 1 } } }', /ai\.chat\.model/],
  ['{ "ai": { "chat": { "provider": "x" } } }', /ai\.chat\.provider: Unknown provider/],
])("refuses %s, says why, and does not overwrite it", async (content, problem) => {
  writeFileSync(settingsFile, content);

  await expect(load()).rejects.toThrow(settingsFile);
  await expect(load()).rejects.toThrow(problem);
  await expect(Effect.runPromise(updateSettings((settings) => settings))).rejects.toThrow(problem);
  expect(readFileSync(settingsFile, "utf8")).toBe(content);
});
