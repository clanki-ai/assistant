import { keySchema } from "@clanki/contracts/chats/browse";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import { Browsers } from "./browser.ts";
import type { StartVm } from "./index.ts";

const parseQuestion = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.Number,
      params: Schema.Struct({
        name: Schema.optionalKey(Schema.String),
        arguments: Schema.optionalKey(
          Schema.Struct({
            url: Schema.optionalKey(Schema.String),
            backendNodeId: Schema.optionalKey(Schema.Number),
            value: Schema.optionalKey(Schema.String),
            selector: Schema.optionalKey(Schema.String),
            script: Schema.optionalKey(Schema.String),
          }),
        ),
      }),
    }),
  ),
);

type Element = { role: string; name: string; isHidden?: boolean };

const FORM = "https://shop.example/form";

/** Every browser shows the same page. Opening `crash` ends the browser, and `hang` never answers. */
function fakeBrowsers() {
  const page = {
    address: "",
    elements: new Map<number, Element>([
      [2, { role: "textbox", name: "Name" }],
      [3, { role: "textbox", name: "City" }],
      [4, { role: "button", name: "Send" }],
    ]),
    extraText: "",
    /** Of the elements in `extraText`. */
    details: new Map<number, Element & { selector?: string }>(),
    canMark: true,
  };
  const seen = {
    running: new Set<string>(),
    started: 0,
    actions: new Array<string>(),
    scripts: new Array<string>(),
  };

  const answer = (
    tool: string,
    input: {
      url?: string;
      backendNodeId?: number;
      value?: string;
      selector?: string;
      script?: string;
    },
  ) => {
    const { url = "", backendNodeId = 0, value = "", selector, script = "" } = input;
    switch (tool) {
      case "goto":
        page.address = url;
        return "";
      case "getUrl":
        return page.address;
      case "tree":
        return [
          "1 RootWebArea 'Shop'",
          ...[...page.elements]
            .filter(([, { isHidden }]) => !isHidden)
            .map(([id, { role, name }]) => ` ${id} [i] ${role} '${name}'`),
          page.extraText,
        ].join("\n");
      // Like Lightpanda, also for an element that is hidden.
      case "nodeDetails":
        return JSON.stringify(page.elements.get(backendNodeId) ?? page.details.get(backendNodeId));
      case "click":
      case "fill":
      case "press":
        seen.actions.push(`${tool} ${selector ?? backendNodeId} ${value}`.trim());
        return "";
      case "evaluate":
        seen.scripts.push(script);
        return page.canMark ? "marked" : "none";
      default:
        return "";
    }
  };

  const start = (name: string): StartVm =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          seen.running.add(name);
          seen.started += 1;
        }),
        () => Effect.sync(() => seen.running.delete(name)),
      );
      return {
        run: () => Effect.die(new Error("Not part of this test")),
        open: () =>
          Effect.gen(function* () {
            const pieces = yield* Queue.unbounded<Uint8Array | null>();
            return {
              write: (text: string) =>
                Effect.gen(function* () {
                  const { id, params } = parseQuestion(text);
                  const input = params.arguments ?? {};
                  if (input.url?.endsWith("/hang")) {
                    return;
                  }
                  if (input.url?.endsWith("/crash")) {
                    yield* Queue.offer(pieces, null);
                    return;
                  }
                  const content = [{ type: "text", text: answer(params.name ?? "", input) }];
                  const message = Buffer.from(
                    `${JSON.stringify({ jsonrpc: "2.0", id, result: { content } })}\n`,
                  );
                  // A piece can end anywhere.
                  yield* Queue.offerAll(pieces, [message.subarray(0, 20), message.subarray(20)]);
                }),
              read: Queue.take(pieces),
            };
          }),
      };
    });
  return { page, seen, layer: Browsers.layerOf(start) };
}

const open = (key: string, address = FORM) =>
  Browsers.use((browsers) => browsers.open(key, address));
const inspect = (key: string, element: number) =>
  Browsers.use((browsers) => browsers.inspect(key, element));

it.effect("runs four browsers, and keeps other work waiting for a minute until one is idle", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* Effect.forEach(["a", "b", "c", "d"], (key) => open(key), { concurrency: "unbounded" });
    yield* TestClock.adjust("3 minutes");
    yield* open("a");
    const inVain = yield* Effect.forkChild(Effect.flip(open("e")), { startImmediately: true });
    yield* TestClock.adjust("59 seconds");
    expect(inVain.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust("1 second");
    expect((yield* Fiber.join(inVain)).code).toBe("no_browser_free");
    expect(seen.running.size).toBe(4);
    expect(seen.started).toBe(4);

    yield* TestClock.adjust("30 seconds");
    const fifth = yield* Effect.forkChild(open("e"), { startImmediately: true });
    yield* TestClock.adjust("30 seconds");
    expect((yield* Fiber.join(fifth)).address).toBe(FORM);
    // The browser of "a" was used in the meantime.
    expect((yield* inspect("a", 4)).label).toBe("Send");
    expect((yield* Effect.flip(inspect("b", 4))).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("gives the place of work that is done to the next at once", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* Effect.forEach(["a", "b", "c", "d"], (key) => open(key));
    const fifth = yield* Effect.forkChild(open("e"), { startImmediately: true });
    yield* Browsers.use((browsers) => browsers.close("a"));
    expect((yield* Fiber.join(fifth)).address).toBe(FORM);
    expect(seen.running.size).toBe(4);
    expect((yield* Effect.flip(inspect("a", 4))).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("gives no browser to work that stopped waiting for one", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* Effect.forEach(["a", "b", "c", "d"], (key) => open(key));
    yield* Fiber.interrupt(yield* Effect.forkChild(open("e"), { startImmediately: true }));
    yield* TestClock.adjust("5 minutes");
    expect(seen.running.size).toBe(0);
    expect(seen.started).toBe(4);
  }).pipe(Effect.provide(layer));
});

it.effect("starts a new browser after one that crashed or does not answer", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* open("a");
    const target = yield* inspect("a", 4);
    expect((yield* Effect.flip(open("a", "https://shop.example/crash"))).code).toBe("vm_failed");
    expect(seen.running.size).toBe(0);

    yield* open("a");
    const click = Browsers.use((browsers) => browsers.click("a", target));
    // It has the same number and label, in a form that is empty again.
    expect((yield* Effect.flip(click)).code).toBe("page_changed");

    const hanging = yield* Effect.forkChild(Effect.flip(open("a", "https://shop.example/hang")));
    yield* TestClock.adjust("75 seconds");
    expect((yield* Fiber.join(hanging)).code).toBe("vm_failed");
    yield* open("a");
    expect(seen.started).toBe(3);
  }).pipe(Effect.provide(layer));
});

it.effect("goes on with the same page after a call that was interrupted", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* open("a");
    const hanging = open("a", "https://shop.example/hang");
    yield* Fiber.interrupt(yield* Effect.forkChild(hanging, { startImmediately: true }));
    expect((yield* inspect("a", 4)).host).toBe("shop.example");
    expect(seen.started).toBe(1);
  }).pipe(Effect.provide(layer));
});

it.effect("acts only on the page and the elements that were inspected", () => {
  const { page, seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    yield* open("a");
    const name = yield* inspect("a", 2);
    const city = yield* inspect("a", 3);
    const send = yield* inspect("a", 4);
    expect(send).toMatchObject({ host: "shop.example", role: "button", label: "Send" });

    yield* browsers.fill("a", [
      { target: name, value: "Ann" },
      { target: city, value: "Delft" },
    ]);
    yield* browsers.press("a", city, "Enter");
    const expected = ["fill 2 Ann", "fill 3 Delft", "press 3"];
    expect(seen.actions).toStrictEqual(expected);

    page.elements.set(4, { role: "button", name: "Pay" });
    expect((yield* Effect.flip(browsers.click("a", send))).code).toBe("page_changed");
    expect((yield* Effect.flip(browsers.press("a", send, "Enter"))).code).toBe("page_changed");
    page.elements.set(4, { role: "button", name: "Send", isHidden: true });
    expect((yield* Effect.flip(browsers.click("a", send))).code).toBe("page_changed");
    page.elements.set(4, { role: "button", name: "Send" });
    page.address = "https://shop.example/other";
    expect((yield* Effect.flip(browsers.click("a", send))).code).toBe("page_changed");
    page.address = FORM;

    page.elements.delete(3);
    const fill = browsers.fill("a", [
      { target: name, value: "Bob" },
      { target: city, value: "Gouda" },
    ]);
    expect((yield* Effect.flip(fill)).code).toBe("page_changed");
    expect(seen.actions).toStrictEqual(expected);

    yield* browsers.click("a", send);
    expect(seen.actions.at(-1)).toBe("click 4");
  }).pipe(Effect.provide(layer));
});

it.effect("tells which texts are next to an element without a name", () => {
  const { page, layer } = fakeBrowsers();
  page.elements.set(3, { role: "textbox", name: "" });
  return Effect.gen(function* () {
    page.extraText = " 5 'Ex: it's 12'\n 6 'Help'";
    yield* open("a");
    expect((yield* inspect("a", 3)).nearby).toStrictEqual(["Name", "Send"]);
    expect((yield* inspect("a", 2)).nearby).toStrictEqual([]);
    page.elements.delete(4);
    page.elements.set(2, { role: "textbox", name: "Name' value='secret" });
    const field = yield* inspect("a", 3);
    expect(field.nearby).toStrictEqual(["Name", "Ex: it's 12"]);

    page.extraText = " 5 'Password'";
    const fill = Browsers.use((browsers) => browsers.fill("a", [{ target: field, value: "x" }]));
    expect((yield* Effect.flip(fill)).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("clicks on what is around a text, and only when it surely is that text", () => {
  const { page, seen, layer } = fakeBrowsers();
  page.elements.clear();
  const rows = [5, 7].map((row) => ({ role: "row", name: "", selector: `tr:has(#c${row})`, row }));
  for (const { row, ...details } of rows) {
    page.details.set(row, details);
    page.details.set(row + 1, { role: "StaticText", name: "Choose" });
  }
  page.extraText = " 5 [i] row\n  6 'Choose'\n 7 [i] row\n  8 'Choose'\n 9 'Choose'";
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    yield* open("a");
    const choose = yield* inspect("a", 8);

    yield* browsers.click("a", choose);
    expect(seen.scripts.at(-1)).toContain(
      '{"within":"tr:has(#c7)","text":"Choose","index":0,"count":1}',
    );
    expect(seen.actions).toStrictEqual(["click [data-clanki-click]"]);

    page.canMark = false;
    expect((yield* Effect.flip(browsers.click("a", choose))).code).toBe("action_impossible");
    expect(seen.actions).toHaveLength(1);
  }).pipe(Effect.provide(layer));
});

it.effect("says when a click changed nothing, and waits a while for what comes later", () => {
  const { page, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    yield* open("a");
    expect((yield* browsers.click("a", yield* inspect("a", 4))).hasChanged).toBe(false);

    const looking = yield* Effect.forkChild(browsers.look("a"), { startImmediately: true });
    yield* TestClock.adjust("9 seconds");
    expect(looking.pollUnsafe()).toBeUndefined();
    page.extraText = " 5 'Free times'";
    yield* TestClock.adjust("1 second");
    expect((yield* Fiber.join(looking)).text).toContain("Free times");
  }).pipe(Effect.provide(layer));
});

it.effect("never ends a long page in the middle of a number", () => {
  const { page, layer } = fakeBrowsers();
  page.elements.clear();
  return Effect.gen(function* () {
    // The cut comes after "12" of the last line.
    page.extraText = ` 5 '${"x".repeat(24_000 - 10)}'\n 1234 [i] button 'Pay'`;
    const { text, title, isCutOff } = yield* open("a");
    expect(title).toBe("Shop");
    expect(isCutOff).toBe(true);
    expect(text.endsWith("x'")).toBe(true);
  }).pipe(Effect.provide(layer));
});

it("refuses keys that would type text", () => {
  const isKey = Schema.is(keySchema);
  expect(["Enter", "Tab", "Escape", "ArrowDown"].every(isKey)).toBe(true);
  expect(["a", "1", " ", "Space", "enter", "Password"].some(isKey)).toBe(false);
});
