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
    { id: "haiku", name: "Haiku", isDefault: false },
    { id: "opus", name: "Opus", isDefault: true },
  ]);
});

it("lists the default under the name of its model when no other entry has that model", () => {
  expect(toProviderModels([usesByDefault("claude-new-1"), opus])).toStrictEqual([
    { id: "default", name: "claude-new-1", isDefault: true },
    { id: "opus", name: "Opus", isDefault: false },
  ]);
});
