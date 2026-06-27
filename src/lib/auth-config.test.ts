import { describe, expect, it } from "vitest";

import {
  LOCAL_AUTH_URL,
  PRODUCTION_AUTH_URL,
  getClientAuthBaseUrl,
  isAllowedPostLoginRedirect,
  isPreviewHostname,
  isSafeRelativePath,
  resolveOAuthCallbackUrl,
  shouldEnableCrossSubdomainCookies,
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

  it("returns preview URLs for OAuth callbacks when allowed", () => {
    const previewUrl = "https://cursor-foo-ontology.ruud-andriessen.workers.dev/entities";

    expect(resolveOAuthCallbackUrl(previewUrl, PRODUCTION_AUTH_URL)).toBe(previewUrl);

    expect(resolveOAuthCallbackUrl("/entities", PRODUCTION_AUTH_URL)).toBe("/entities");
    expect(resolveOAuthCallbackUrl(`${PRODUCTION_AUTH_URL}/entities`, PRODUCTION_AUTH_URL)).toBe(
      "/entities",
    );
  });

  it("allows post-login redirects to preview hosts", () => {
    expect(
      isAllowedPostLoginRedirect("https://cursor-foo-ontology.ruud-andriessen.workers.dev/"),
    ).toBe(true);
    expect(isAllowedPostLoginRedirect(`${PRODUCTION_AUTH_URL}/`)).toBe(true);
    expect(isAllowedPostLoginRedirect("/entities")).toBe(true);
  });

  it("enables cross-subdomain cookies only on workers.dev hosts", () => {
    expect(shouldEnableCrossSubdomainCookies(PRODUCTION_AUTH_URL)).toBe(true);
    expect(
      shouldEnableCrossSubdomainCookies("https://cursor-foo-ontology.ruud-andriessen.workers.dev"),
    ).toBe(true);
    expect(shouldEnableCrossSubdomainCookies(LOCAL_AUTH_URL)).toBe(false);
    expect(shouldEnableCrossSubdomainCookies("http://127.0.0.1:3000")).toBe(false);
    expect(shouldEnableCrossSubdomainCookies("not-a-url")).toBe(false);
  });

  it("rejects protocol-relative redirect paths", () => {
    expect(isSafeRelativePath("//evil.com")).toBe(false);
    expect(isSafeRelativePath("/entities")).toBe(true);
    expect(isSafeRelativePath("/")).toBe(true);
    expect(isSafeRelativePath("/api/entities")).toBe(false);

    expect(isAllowedPostLoginRedirect("//evil.com")).toBe(false);
    expect(isAllowedPostLoginRedirect("//evil.com/phish")).toBe(false);
    expect(isAllowedPostLoginRedirect("/api/entities")).toBe(false);

    expect(resolveOAuthCallbackUrl("//evil.com", PRODUCTION_AUTH_URL)).toBe("/");
    expect(resolveOAuthCallbackUrl("/api/chat", PRODUCTION_AUTH_URL)).toBe("/");
    expect(resolveOAuthCallbackUrl("/entities", PRODUCTION_AUTH_URL)).toBe("/entities");
  });
});
