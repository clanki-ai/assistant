import { describe, expect, it } from "vitest";

import { CHAT_MODELS, DEFAULT_CHAT_MODEL, resolveChatModel } from "./models.ts";

describe("resolveChatModel", () => {
  it("defaults to Kimi K2.6", () => {
    expect(resolveChatModel(undefined)).toBe(DEFAULT_CHAT_MODEL);
    expect(DEFAULT_CHAT_MODEL).toBe(CHAT_MODELS.kimiK26);
  });

  it("accepts allowed model ids from forwarded props", () => {
    expect(resolveChatModel({ model: CHAT_MODELS.gemma426b })).toBe(CHAT_MODELS.gemma426b);
  });

  it("rejects unknown model ids", () => {
    expect(resolveChatModel({ model: "@cf/meta/llama-4-scout-17b-16e-instruct" })).toBe(
      DEFAULT_CHAT_MODEL,
    );
  });
});
