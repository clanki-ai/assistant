import { expect, it } from "vite-plus/test";

import { toProviderModels } from "./index.ts";

const opus = { value: "opus", displayName: "Opus", resolvedModel: "claude-opus-9" };
const haiku = { value: "haiku", displayName: "Haiku", resolvedModel: "claude-haiku-9" };
const usesByDefault = (resolvedModel: string) => ({
  value: "default",
  displayName: "Default (recommended)",
  resolvedModel,
});

it("marks the model that the default stands for", () => {
  expect(toProviderModels([usesByDefault("claude-opus-9"), haiku, opus])).toStrictEqual([
    { id: "haiku", name: "Haiku 9", isDefault: false },
    { id: "opus", name: "Opus 9", isDefault: true },
  ]);
});

it("lists the default under the name of its model when no other entry has that model", () => {
  expect(toProviderModels([usesByDefault("claude-new-1"), opus])).toStrictEqual([
    { id: "default", name: "New 1", isDefault: true },
    { id: "opus", name: "Opus 9", isDefault: false },
  ]);
});

it.each([
  ["Opus", "claude-opus-4-8", "Opus 4.8"],
  ["Haiku", "claude-haiku-4-5-20251001", "Haiku 4.5"],
  ["Sonnet", "claude-sonnet-4-20250514", "Sonnet 4"],
  ["Opus (1M context)", "claude-opus-4-8[1m]", "Opus 4.8 (1M context)"],
  ["Opus 4.8", "claude-opus-4-8", "Opus 4.8"],
  ["Custom", "my-gateway-model", "Custom"],
])("names %s, which is %s, %s", (displayName, resolvedModel, name) => {
  expect(toProviderModels([{ value: "model", displayName, resolvedModel }])).toStrictEqual([
    { id: "model", name, isDefault: false },
  ]);
});
