import { describe, expect, it } from "vite-plus/test";

import { decodeGmailBase64Url, extractGmailMessageBodies } from "./body.ts";

describe("decodeGmailBase64Url", () => {
  it("decodes Gmail base64url payloads", () => {
    expect(decodeGmailBase64Url("SGVsbG8gd29ybGQ")).toBe("Hello world");
  });
});

describe("extractGmailMessageBodies", () => {
  it("extracts plain text from a simple message payload", () => {
    const bodies = extractGmailMessageBodies({
      mimeType: "text/plain",
      body: { data: btoa("Hello from Gmail") },
    });

    expect(bodies.bodyText).toBe("Hello from Gmail");
    expect(bodies.bodyHtml).toBeNull();
  });

  it("extracts nested multipart alternative bodies", () => {
    const bodies = extractGmailMessageBodies({
      mimeType: "multipart/alternative",
      parts: [
        {
          mimeType: "text/plain",
          body: { data: btoa("Plain version") },
        },
        {
          mimeType: "text/html",
          body: { data: btoa("<p>HTML version</p>") },
        },
      ],
    });

    expect(bodies.bodyText).toBe("Plain version");
    expect(bodies.bodyHtml).toBe("<p>HTML version</p>");
  });

  it("prefers the longest body part when duplicates exist", () => {
    const bodies = extractGmailMessageBodies({
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            {
              mimeType: "text/plain",
              body: { data: btoa("Short") },
            },
            {
              mimeType: "text/plain",
              body: { data: btoa("This is the full plain body") },
            },
          ],
        },
      ],
    });

    expect(bodies.bodyText).toBe("This is the full plain body");
  });
});
