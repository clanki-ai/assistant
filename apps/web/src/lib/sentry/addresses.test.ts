import { expect, it } from "vite-plus/test";

import { removeQueries, withoutQueries } from "./addresses.ts";

it("removes queries and the token of a one-time link wherever a report has them, and nothing else", () => {
  const page = "http://127.0.0.1:3000/connect";
  const report = {
    message: "Why? Because of #1",
    request: { url: `${page}#id.secret`, headers: { Referer: "http://127.0.0.1:3000/chat?q=me" } },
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

  expect(removeQueries(report)).toStrictEqual({
    message: "Why? Because of #1",
    request: { url: page, headers: { Referer: "http://127.0.0.1:3000/chat" } },
    breadcrumbs: [
      { category: "navigation", data: { from: "/connect", to: "/entities" } },
      { category: "fetch", data: { url: "/api/entities", status_code: 200 } },
    ],
    spans: [{ description: `GET ${page} in 5 ms`, data: { start: 1 } }],
    recorded: JSON.stringify({ name: page, size: 1 }),
  });
});

/** As Sentry sends it, with a line about it first. */
const record = (page: string, link: string) =>
  `{"segment_id":0}\n${JSON.stringify([{ type: 4, data: { href: page } }, { attributes: { href: link } }])}`;
const describeReplay = (page: string) => ({
  type: "replay_event" as const,
  urls: [page],
  error_ids: [],
  trace_ids: [],
  replay_id: "1",
  replay_start_timestamp: 1,
  segment_id: 0,
  replay_type: "buffer" as const,
});

it("cleans whatever is sent, also the recording of the page", async () => {
  const sent: unknown[] = [];
  const transport = withoutQueries(() => ({
    send: (envelope) => {
      sent.push(envelope[1]);
      return Promise.resolve({});
    },
    flush: () => Promise.resolve(true),
  }))({ url: "http://sentry.example", recordDroppedEvent: () => undefined });
  const page = "http://a.example/connect";
  const about = { type: "replay_recording" as const, length: 1 };
  const event = { type: "replay_event" as const };
  const replay = () => describeReplay(`${page}?q=me#token`);

  const headers = { event_id: "1", sent_at: "now" };
  await transport.send([
    headers,
    [[{ type: "event" }, { type: undefined, request: { url: `${page}#token` } }]],
  ]);
  const recording = record(`${page}?q=me#token`, "/entities?filter=ada");
  await transport.send([
    {},
    [
      [event, replay()],
      [about, recording],
    ],
  ]);
  // It cannot look into this one.
  await transport.send([
    {},
    [
      [event, replay()],
      [about, Buffer.from("compressed")],
    ],
  ]);

  expect(sent).toStrictEqual([
    [[{ type: "event" }, { type: undefined, request: { url: page } }]],
    [
      [event, describeReplay(page)],
      [about, record(page, "/entities")],
    ],
  ]);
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
  expect(removeQueries({ text })).toStrictEqual({ text: cleaned });
});
