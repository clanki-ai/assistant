import { describe, expect, it } from "vitest";

import { isDevAuthEnabled, isDevSignInAllowed } from "#/lib/dev-auth.ts";

describe("dev-auth", () => {
  it("reflects the dev flag", () => {
    expect(isDevAuthEnabled(true)).toBe(true);
    expect(isDevAuthEnabled(false)).toBe(false);
  });

  it("only allows dev sign-in on local hostnames with local D1 in dev mode", () => {
    expect(isDevSignInAllowed(true, "localhost", true)).toBe(true);
    expect(isDevSignInAllowed(true, "127.0.0.1", true)).toBe(true);
  });

  it("rejects dev sign-in outside dev mode, off local hostnames, or on remote D1", () => {
    expect(isDevSignInAllowed(false, "localhost", true)).toBe(false);
    expect(isDevSignInAllowed(true, "ontology.ruud-andriessen.workers.dev", true)).toBe(false);
    expect(isDevSignInAllowed(true, "cursor-foo-ontology.ruud-andriessen.workers.dev", true)).toBe(
      false,
    );
    expect(isDevSignInAllowed(false, "ontology.ruud-andriessen.workers.dev", true)).toBe(false);
    expect(isDevSignInAllowed(true, "localhost", false)).toBe(false);
    expect(isDevSignInAllowed(true, "127.0.0.1", false)).toBe(false);
  });
});
