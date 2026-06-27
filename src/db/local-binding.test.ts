import { describe, expect, it } from "vitest";

import { isLocalD1BindingMeta } from "#/db/local-binding.ts";

describe("isLocalD1BindingMeta", () => {
  const noForceLocal = "";

  it("treats CLOUDFLARE_VITE_FORCE_LOCAL=true as a local-DB signal", () => {
    expect(isLocalD1BindingMeta({ remoteProxyConnectionString: "ws://remote" }, "true")).toBe(true);
    expect(isLocalD1BindingMeta({}, "true")).toBe(true);
  });

  it("detects remote D1 proxy bindings", () => {
    expect(isLocalD1BindingMeta({ remoteProxyConnectionString: "ws://remote" }, noForceLocal)).toBe(
      false,
    );
  });

  it("treats bindings without remoteProxyConnectionString as local", () => {
    expect(isLocalD1BindingMeta({}, noForceLocal)).toBe(true);
    expect(isLocalD1BindingMeta(null, noForceLocal)).toBe(true);
  });
});
