import { describe, expect, it } from "vitest";

import {
  PRODUCTION_AUTH_URL,
  getClientAuthBaseUrl,
  isAllowedPostLoginRedirect,
  isPreviewHostname,
  isSafeRelativePath,
  resolveOAuthCallbackUrl,
} from "#/lib/auth-config.ts";

describe("auth-config", () => {
  it("uses localhost auth URL only on local hostnames", () => {
    expect(getClientAuthBaseUrl("localhost")).toBe("http://localhost:3000");
    expect(getClientAuthBaseUrl("127.0.0.1")).toBe("http://localhost:3000");
    expect(getClientAuthBaseUrl("ontology.ruud-andriessen.workers.dev")).toBe(PRODUCTION_AUTH_URL);
    expect(getClientAuthBaseUrl("cursor-foo-ontology.ruud-andriessen.workers.dev")).toBe(
      PRODUCTION_AUTH_URL,
    );
  });

  it("detects preview hostnames", () => {
    expect(isPreviewHostname("cursor-foo-ontology.ruud-andriessen.workers.dev")).toBe(true);
    expect(isPreviewHostname("ontology.ruud-andriessen.workers.dev")).toBe(false);
    expect(isPreviewHostname("localhost")).toBe(false);
  });

  it("keeps OAuth callbacks on the auth origin", () => {
    expect(
      resolveOAuthCallbackUrl(
        "https://cursor-foo-ontology.ruud-andriessen.workers.dev/entities",
        PRODUCTION_AUTH_URL,
      ),
    ).toBe("/");

    expect(resolveOAuthCallbackUrl("/entities", PRODUCTION_AUTH_URL)).toBe("/entities");
    expect(resolveOAuthCallbackUrl(`${PRODUCTION_AUTH_URL}/entities`, PRODUCTION_AUTH_URL)).toBe(
      "/entities",
    );
  });

  it("blocks post-login redirects to preview hosts", () => {
    expect(
      isAllowedPostLoginRedirect("https://cursor-foo-ontology.ruud-andriessen.workers.dev/"),
    ).toBe(false);
    expect(isAllowedPostLoginRedirect(`${PRODUCTION_AUTH_URL}/`)).toBe(true);
    expect(isAllowedPostLoginRedirect("/entities")).toBe(true);
  });

  it("rejects protocol-relative redirect paths", () => {
    expect(isSafeRelativePath("//evil.com")).toBe(false);
    expect(isSafeRelativePath("/entities")).toBe(true);
    expect(isSafeRelativePath("/")).toBe(true);

    expect(isAllowedPostLoginRedirect("//evil.com")).toBe(false);
    expect(isAllowedPostLoginRedirect("//evil.com/phish")).toBe(false);

    expect(resolveOAuthCallbackUrl("//evil.com", PRODUCTION_AUTH_URL)).toBe("/");
    expect(resolveOAuthCallbackUrl("/entities", PRODUCTION_AUTH_URL)).toBe("/entities");
  });
});
