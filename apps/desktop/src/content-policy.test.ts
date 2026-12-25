import { describe, expect, it } from "vite-plus/test";

import {
  isAllowedRequest,
  isAppUrl,
  toExternalUrl,
  withContentSecurityPolicy,
} from "./content-policy.ts";

const APP = "http://127.0.0.1:20001";

describe("isAppUrl", () => {
  it.each([
    "http://127.0.0.1:20002/",
    "http://localhost:20001/",
    "https://127.0.0.1:20001/",
    "http://127.0.0.1:20001@evil.example/",
    "http://127.0.0.1:20001.evil.example/",
    `blob:${APP}/8d5f`,
    "file:///etc/hosts",
    "data:text/html,hi",
    "javascript:alert(1)",
    "about:blank",
    "",
  ])("keeps the window away from '%s'", (url) => {
    expect(isAppUrl(url, APP)).toBe(false);
  });

  it("allows every page of the app", () => {
    expect(isAppUrl(`${APP}/entities?sort=id#top`, APP)).toBe(true);
  });
});

describe("isAllowedRequest", () => {
  it.each(["https://tracker.example/pixel.gif", "ws://127.0.0.1:9229/", "file:///etc/hosts"])(
    "refuses '%s'",
    (url) => {
      expect(isAllowedRequest(url, APP)).toBe(false);
    },
  );

  it.each([`${APP}/api/entities`, "ws://127.0.0.1:20001/", "data:image/png;base64,AA=="])(
    "allows '%s'",
    (url) => {
      expect(isAllowedRequest(url, APP)).toBe(true);
    },
  );
});

describe("toExternalUrl", () => {
  it.each([
    "file:///Applications/Calculator.app",
    "smb://evil.example/share",
    "vscode://file/etc/hosts",
    "javascript:alert(1)",
    "ms-msdt:/id",
    `${APP}/entities`,
    "not a link",
  ])("does not hand '%s' to another program", (url) => {
    expect(toExternalUrl(url, APP)).toBeNull();
  });

  it.each(["https://example.com/a?b=c", "http://example.com/", "mailto:someone@example.com"])(
    "opens '%s' outside the app",
    (url) => {
      expect(toExternalUrl(url, APP)).toBe(url);
    },
  );
});

describe("withContentSecurityPolicy", () => {
  it("applies next to a policy from the server, whatever its spelling", () => {
    expect(
      withContentSecurityPolicy({ "content-security-policy": ["script-src 'none'"] }),
    ).toStrictEqual({
      "content-security-policy": [
        "script-src 'none'",
        expect.stringContaining("default-src 'self'"),
      ],
    });
  });

  it("adds one next to the other headers", () => {
    expect(withContentSecurityPolicy({ "x-other": ["1"] })).toStrictEqual({
      "x-other": ["1"],
      "Content-Security-Policy": [expect.stringContaining("default-src 'self'")],
    });
  });
});
