import { describe, expect, it } from "vite-plus/test";

import {
  parseAuthHint,
  parseThemeHint,
  resolveThemeClass,
  serializeAuthHint,
} from "#/lib/ui-hints.ts";

describe("ui-hints", () => {
  it("parses valid theme hints", () => {
    expect(parseThemeHint("dark")).toBe("dark");
    expect(parseThemeHint("invalid")).toBeNull();
  });

  it("serializes and parses auth hints", () => {
    const value = serializeAuthHint({
      name: "Ada",
      email: "ada@example.com",
    });

    expect(parseAuthHint(value)).toEqual({
      v: 1,
      signedIn: true,
      user: {
        name: "Ada",
        email: "ada@example.com",
      },
    });
  });

  it("rejects malformed auth hints", () => {
    expect(parseAuthHint("{not-json")).toBeNull();
    expect(parseAuthHint(JSON.stringify({ v: 2 }))).toBeNull();
  });

  it("resolves theme classes", () => {
    expect(resolveThemeClass("light")).toBe("light");
    expect(resolveThemeClass("auto", true)).toBe("dark");
    expect(resolveThemeClass("auto", false)).toBe("light");
  });
});
