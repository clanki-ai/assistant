import * as Schema from "effect/Schema";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { composeAppPage } from "./page.ts";

type Rows = (rows: unknown) => void;
type Clanki = {
  sql: (query: string, params?: unknown[]) => Promise<unknown>;
  live: (query: string, params: unknown[] | Rows, ...rest: unknown[]) => () => void;
};

const parseMessage = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ type: Schema.String, id: Schema.optional(Schema.String) })),
);

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Runs the binding library as in the frame of the web and phone app. */
async function openPage() {
  const [, binding] = /<script>(.*)<\/script>/s.exec(composeAppPage("")) ?? [];
  const page = new EventTarget();
  const messages: string[] = [];
  const clanki: Clanki = { sql: () => Promise.resolve(null), live: () => () => undefined };
  const window = { clanki };
  const parent = { postMessage: (message: string) => messages.push(message) };
  const document = {
    createElement: () => ({ setAttribute: () => undefined }),
  };
  vi.stubGlobal("window", window);
  vi.stubGlobal("parent", parent);
  vi.stubGlobal("document", document);
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  // The same text again would not run again.
  const text = `${binding}// ${crypto.randomUUID()}`;
  await import(`data:text/javascript,${encodeURIComponent(text)}`);
  return {
    clanki: window.clanki,
    messages,
    answer: (answer: object) => {
      const { id } = parseMessage(messages.at(-1));
      const data = JSON.stringify({ ...answer, id });
      page.dispatchEvent(Object.assign(new Event("message"), { source: parent, data }));
    },
  };
}

it("gives the rows of a query, or fails with the message", async () => {
  const { clanki, answer, messages } = await openPage();
  expect(messages).toStrictEqual(['{"type":"start"}']);

  const rows = clanki.sql("SELECT ?", [7]);
  expect(JSON.parse(messages.at(-1) ?? "")).toMatchObject({
    type: "call",
    method: "sql",
    params: { sql: "SELECT ?", params: [7] },
  });
  answer({ type: "result", value: [{ id: 7 }] });
  await expect(rows).resolves.toStrictEqual([{ id: 7 }]);

  const refused = clanki.sql("DELETE");
  answer({ type: "error", message: "No" });
  await expect(refused).rejects.toMatchObject({ message: "No" });
});

it("calls the function of a live query each time, until the page stops it", async () => {
  const { clanki, answer, messages } = await openPage();
  const show = vi.fn<Rows>();
  const showError = vi.fn<(error: Error) => void>();
  const stop = clanki.live("SELECT 1", show, showError);
  answer({ type: "result", value: [1] });
  answer({ type: "error", message: "No" });
  answer({ type: "result", value: [2] });
  expect(show.mock.calls).toStrictEqual([[[1]], [[2]]]);
  expect(showError.mock.calls).toMatchObject([[{ message: "No" }]]);

  stop();
  expect(parseMessage(messages.at(-1))).toMatchObject({ type: "stop" });
  answer({ type: "result", value: [3] });
  expect(show).toHaveBeenCalledTimes(2);
});
