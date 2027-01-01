import { expect, it } from "vite-plus/test";

import { cleanAddresses, withCleanAddresses } from "./addresses.ts";

const ORIGIN = "http://127.0.0.1:3000";

it("removes the origin, queries and the token of a one-time link wherever a report has them, and nothing else", () => {
  const page = `${ORIGIN}/connect`;
  const report = {
    message: "Why? Because of #1",
    request: { url: `${page}#id.secret`, headers: { Referer: `${ORIGIN}/chat?q=me` } },
    breadcrumbs: [
      { category: "navigation", data: { from: "/connect#id.secret", to: "/entities?filter=ada" } },
      { category: "fetch", data: { url: "/api/entities?filter=ada", status_code: 200 } },
    ],
    spans: [
      {
        description: `GET ${page}?q=me#id.secret in 5 ms`,
        data: { "http.query": "?q=me", "url.fragment": "#id.secret", start: 1 },
      },
    ],
    recorded: JSON.stringify({ name: `${page}?q=me`, size: 1 }),
  };

  expect(cleanAddresses(report, ORIGIN)).toStrictEqual({
    message: "Why? Because of #1",
    request: { url: "app:///connect", headers: { Referer: "app:///chat" } },
    breadcrumbs: [
      { category: "navigation", data: { from: "/connect", to: "/entities" } },
      { category: "fetch", data: { url: "/api/entities", status_code: 200 } },
    ],
    spans: [{ description: "GET app:///connect in 5 ms", data: { start: 1 } }],
    recorded: JSON.stringify({ name: "app:///connect", size: 1 }),
  });
});

it("cleans whatever is sent", async () => {
  const sent: unknown[] = [];
  const transport = withCleanAddresses(
    () => ({
      send: (envelope) => {
        sent.push(envelope[1]);
        return Promise.resolve({});
      },
      flush: () => Promise.resolve(true),
    }),
    ORIGIN,
  )({ url: "http://sentry.example", recordDroppedEvent: () => undefined });
  const url = "http://a.example/connect";
  await transport.send([
    { event_id: "1", sent_at: "now" },
    [[{ type: "event" }, { type: undefined, request: { url: `${url}#token` } }]],
  ]);

  expect(sent).toStrictEqual([[[{ type: "event" }, { type: undefined, request: { url } }]]]);
});

it.each([
  ["http://a.example/o'brien?q=it's me", "http://a.example/o'brien me"],
  ["connect#id.long-secret", "connect"],
  ["/search?ada", "/search"],
  ["?settings=providers", ""],
  ["entities?filter=ada", "entities"],
  ["boom at /connect?m=secret", "boom at /connect"],
  ["failed: 'connect?m=secret'", "failed: 'connect"],
  ["colour #ff00aa, issue owner/name, C#minor", "colour #ff00aa, issue owner/name, C#minor"],
])("cleans %j", (text, cleaned) => {
  expect(cleanAddresses({ text }, ORIGIN)).toStrictEqual({ text: cleaned });
});
