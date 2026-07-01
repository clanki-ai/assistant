import { describe, expect, it } from "vitest";

import { isDocumentNavigation, isLoginPath, isProtectedAppPath } from "#/lib/document-request.ts";

describe("document-request", () => {
  it("detects document navigations via sec-fetch-dest", () => {
    const request = new Request("https://example.com/entities", {
      headers: { "sec-fetch-dest": "document" },
    });

    expect(isDocumentNavigation(request)).toBe(true);
  });

  it("falls back to Accept: text/html for GET requests", () => {
    const request = new Request("https://example.com/entities", {
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    expect(isDocumentNavigation(request)).toBe(true);
  });

  it("ignores non-document fetches", () => {
    const request = new Request("https://example.com/api/entities", {
      headers: { "sec-fetch-dest": "empty", accept: "application/json" },
    });

    expect(isDocumentNavigation(request)).toBe(false);
  });

  it("classifies protected app paths", () => {
    expect(isProtectedAppPath("/")).toBe(true);
    expect(isProtectedAppPath("/entities")).toBe(true);
    expect(isProtectedAppPath("/entities/person")).toBe(true);
    expect(isProtectedAppPath("/integrations")).toBe(true);
    expect(isProtectedAppPath("/automations")).toBe(true);
    expect(isProtectedAppPath("/automations/42")).toBe(true);
    expect(isProtectedAppPath("/automations/42/runs")).toBe(true);
    expect(isLoginPath("/login")).toBe(true);
    expect(isProtectedAppPath("/login")).toBe(false);
    expect(isProtectedAppPath("/api/entities")).toBe(false);
    expect(isProtectedAppPath("/this-route-does-not-exist")).toBe(false);
  });
});
