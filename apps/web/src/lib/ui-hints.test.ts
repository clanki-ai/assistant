import { describe, expect, it } from "vite-plus/test";

import { parseThemeHint, resolveThemeClass } from "#/lib/ui-hints.ts";

describe("ui-hints", () => {
  it("parses valid theme hints", () => {
    expect(parseThemeHint("dark")).toBe("dark");
    expect(parseThemeHint("invalid")).toBeNull();
  });

  it("resolves theme classes", () => {
    expect(resolveThemeClass("light")).toBe("light");
    expect(resolveThemeClass("auto", true)).toBe("dark");
    expect(resolveThemeClass("auto", false)).toBe("light");
  });
});
