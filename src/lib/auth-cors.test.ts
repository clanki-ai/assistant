import { describe, expect, it } from "vitest";

import { PRODUCTION_AUTH_URL } from "#/lib/auth-config.ts";
import {
  handleAuthCorsPreflight,
  handleAuthRequest,
  isTrustedAuthOrigin,
  withAuthCors,
} from "#/lib/auth-cors.ts";

describe("isTrustedAuthOrigin", () => {
  it("allows local and production auth origins", () => {
    expect(isTrustedAuthOrigin("http://localhost:3000")).toBe(true);
    expect(isTrustedAuthOrigin(PRODUCTION_AUTH_URL)).toBe(true);
  });

  it("allows preview worker origins", () => {
    expect(
      isTrustedAuthOrigin(
        "https://cursor-chat-virtualization-b213-ontology.ruud-andriessen.workers.dev",
      ),
    ).toBe(true);
  });

  it("rejects untrusted origins", () => {
    expect(isTrustedAuthOrigin("https://evil.example.com")).toBe(false);
    expect(isTrustedAuthOrigin("not-a-url")).toBe(false);
  });
});

describe("handleAuthCorsPreflight", () => {
  it("returns CORS headers for trusted preview origins", () => {
    const origin = "https://cursor-foo-ontology.ruud-andriessen.workers.dev";
    const response = handleAuthCorsPreflight(
      new Request("https://ontology.ruud-andriessen.workers.dev/api/auth/sign-in/social", {
        method: "OPTIONS",
        headers: { Origin: origin },
      }),
    );

    expect(response?.status).toBe(204);
    expect(response?.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response?.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  });

  it("rejects untrusted origins", () => {
    const response = handleAuthCorsPreflight(
      new Request("https://ontology.ruud-andriessen.workers.dev/api/auth/sign-in/social", {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example.com" },
      }),
    );

    expect(response?.status).toBe(403);
  });
});

describe("withAuthCors", () => {
  it("adds CORS headers to auth responses for trusted origins", async () => {
    const origin = "https://cursor-foo-ontology.ruud-andriessen.workers.dev";
    const response = withAuthCors(
      new Request("https://ontology.ruud-andriessen.workers.dev/api/auth/get-session", {
        headers: { Origin: origin },
      }),
      new Response(JSON.stringify({ session: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  });
});

describe("handleAuthRequest", () => {
  it("handles OPTIONS preflight without invoking the auth handler", async () => {
    const response = await handleAuthRequest(
      new Request("https://ontology.ruud-andriessen.workers.dev/api/auth/sign-in/social", {
        method: "OPTIONS",
        headers: {
          Origin: "https://cursor-foo-ontology.ruud-andriessen.workers.dev",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://cursor-foo-ontology.ruud-andriessen.workers.dev",
    );
  });
});
