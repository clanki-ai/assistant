import { expect, it } from "vite-plus/test";

import { removeLinkTokens } from "./link-token.ts";

it("removes the token of a one-time link wherever a report has it, and nothing else", () => {
  const page = "http://127.0.0.1:3000/connect";
  const report = {
    request: { url: `${page}#id.secret`, headers: { Referer: "http://127.0.0.1:3000/chat#part" } },
    breadcrumbs: [{ category: "navigation", data: { from: "/connect#id.secret", to: "/connect" } }],
    spans: [{ description: `loaded ${page}#id.secret in 5 ms`, start: 1 }],
  };

  expect(removeLinkTokens(report)).toEqual({
    request: { url: page, headers: { Referer: "http://127.0.0.1:3000/chat#part" } },
    breadcrumbs: [{ category: "navigation", data: { from: "/connect", to: "/connect" } }],
    spans: [{ description: `loaded ${page} in 5 ms`, start: 1 }],
  });
});
