import { keySchema } from "@clanki/contracts/chats/browse";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import { Browsers } from "./browser.ts";
import type { StartVm } from "./index.ts";
import { CLICK, FILL, FIND_PLACE, FOCUS } from "./page-scripts.ts";

const parseQuestion = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.Number,
      method: Schema.String,
      params: Schema.Struct({
        url: Schema.optionalKey(Schema.String),
        targetId: Schema.optionalKey(Schema.String),
        backendNodeId: Schema.optionalKey(Schema.Number),
        objectId: Schema.optionalKey(Schema.String),
        functionDeclaration: Schema.optionalKey(Schema.String),
        arguments: Schema.optionalKey(Schema.Array(Schema.Struct({ value: Schema.String }))),
        text: Schema.optionalKey(Schema.String),
        type: Schema.optionalKey(Schema.String),
        key: Schema.optionalKey(Schema.String),
        x: Schema.optionalKey(Schema.Number),
        accept: Schema.optionalKey(Schema.Boolean),
      }),
    }),
  ),
);
type Question = ReturnType<typeof parseQuestion>;

type Element = { role: string; name: string; options?: string[] };

const FORM = "https://shop.example/form";

const EVENTS = [
  { method: "Page.javascriptDialogOpening", params: { type: "confirm" } },
  { method: "Page.javascriptDialogOpening", params: { type: "beforeunload" } },
]
  .map((event) => `${JSON.stringify(event)}\0`)
  .join("");

/**
 * Every browser shows the same page. Opening `crash` ends the browser, `slow` gets no answer, and after
 * `hang` nothing does.
 */
function fakeBrowsers() {
  const page = {
    address: "",
    loaderId: "first",
    /** By the number in the browser, which is not the number that the AI gets. */
    elements: new Map<number, Element>([
      [20, { role: "textbox", name: "Name" }],
      [30, { role: "textbox", name: "City" }],
      [40, { role: "button", name: "Send" }],
    ]),
    place: "reached",
    tabs: new Array<string>(),
    /** What the page does then. */
    onClick: (): unknown => null,
    asksOnOpen: false,
  };
  const seen = { running: new Set<string>(), started: 0, actions: new Array<string>() };

  let isHanging = false;
  const listNodes = () => {
    const nodes = [...page.elements].flatMap(([id, { role, name, options }]) => [
      {
        nodeId: `${id}`,
        ignored: false,
        role: { value: role },
        name: { value: name },
        backendDOMNodeId: id,
        childIds: options ? [`${id}-popup`] : [],
      },
      ...(options
        ? [
            {
              nodeId: `${id}-popup`,
              ignored: false,
              role: { value: "MenuListPopup" },
              childIds: options.map((option) => `${id}-${option}`),
            },
            ...options.map((option) => ({
              nodeId: `${id}-${option}`,
              ignored: false,
              role: { value: "option" },
              name: { value: option },
            })),
          ]
        : []),
    ]);
    const root = {
      nodeId: "root",
      ignored: false,
      role: { value: "RootWebArea" },
      name: { value: "Shop" },
      childIds: [...page.elements.keys()].map(String),
    };
    return [root, ...nodes];
  };

  let filled = "";
  const runScript = ({ objectId, functionDeclaration = "" }: Question["params"]) => {
    switch (functionDeclaration) {
      case FIND_PLACE:
        return page.place === "reached" ? { x: Number(objectId), y: 0 } : page.place;
      case CLICK:
        seen.actions.push(`click ${objectId} without the mouse`);
        return true;
      case FILL:
        filled = `fill ${objectId}`;
        return page.elements.get(Number(objectId))?.role === "textbox" ? "type" : "impossible";
      case FOCUS:
        filled = `press ${objectId}`;
        return true;
      default:
        throw new Error(`Unknown script: ${functionDeclaration}`);
    }
  };

  const answer = ({ method, params }: Question): unknown => {
    switch (method) {
      case "Target.createTarget":
        page.tabs.push("tab");
        return { targetId: "tab" };
      case "Target.getTargets":
        return { targetInfos: page.tabs.map((targetId) => ({ targetId, type: "page" })) };
      case "Target.closeTarget":
        page.tabs = page.tabs.filter((tab) => tab !== params.targetId);
        return {};
      case "Target.attachToTarget":
        return { sessionId: `session of ${params.targetId}` };
      case "Page.navigate":
        page.address = params.url ?? "";
        return {};
      case "Page.getFrameTree":
        return {
          frameTree: { frame: { id: "frame", loaderId: page.loaderId, url: page.address } },
        };
      case "Accessibility.getFullAXTree":
        return { nodes: listNodes() };
      case "Runtime.evaluate":
        return { result: { value: JSON.stringify([page.address, ...page.elements.values()]) } };
      case "Page.createIsolatedWorld":
        return { executionContextId: 1 };
      case "DOM.resolveNode":
        return { object: { objectId: `${params.backendNodeId}` } };
      case "Runtime.callFunctionOn":
        return { result: { value: runScript(params) } };
      case "Input.dispatchMouseEvent":
        if (params.type === "mouseReleased") {
          seen.actions.push(`click ${params.x}`);
          page.onClick();
        }
        return {};
      case "Input.insertText":
        seen.actions.push(`${filled} ${params.text}`);
        return {};
      case "Input.dispatchKeyEvent":
        if (params.type === "keyDown") {
          seen.actions.push(`${filled} ${params.key}`);
        }
        return {};
      default:
        return {};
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
            isHanging = false;
            page.tabs = ["first tab"];
            return {
              write: (text: string) =>
                Effect.gen(function* () {
                  const question = parseQuestion(text.replace("\0", ""));
                  const { id, method, params } = question;
                  isHanging ||= params.url?.endsWith("/hang") ?? false;
                  if (isHanging || params.url?.endsWith("/slow")) {
                    return;
                  }
                  if (params.url?.endsWith("/crash")) {
                    yield* Queue.offer(pieces, null);
                    return;
                  }
                  if (method === "Page.handleJavaScriptDialog") {
                    seen.actions.push(params.accept ? "yes" : "no");
                  }
                  const events = method === "Page.navigate" && page.asksOnOpen ? EVENTS : "";
                  const message = Buffer.from(
                    `${events}${JSON.stringify({ id, result: answer(question) })}\0`,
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

/** A page is ready only after a while in which nothing changes. */
const waitFor = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(work, { startImmediately: true });
    while (!fiber.pollUnsafe()) {
      yield* TestClock.adjust("250 millis");
    }
    return yield* Fiber.join(fiber);
  });
const open = (key: string, address = FORM) =>
  Browsers.use((browsers) => browsers.open(key, address));
const inspect = (key: string, element: number) =>
  Browsers.use((browsers) => browsers.inspect(key, element));

it.effect("runs two browsers, and keeps other work waiting for a minute until one is idle", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    yield* waitFor(open("b"));
    yield* TestClock.adjust("3 minutes");
    yield* waitFor(open("a"));
    const inVain = yield* Effect.forkChild(Effect.flip(open("c")), { startImmediately: true });
    yield* TestClock.adjust("59 seconds");
    expect(inVain.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust("1 second");
    expect((yield* Fiber.join(inVain)).code).toBe("no_browser_free");
    expect(seen.running.size).toBe(2);
    expect(seen.started).toBe(2);

    yield* TestClock.adjust("30 seconds");
    expect((yield* waitFor(open("c"))).address).toBe(FORM);
    // The browser of "a" was used in the meantime.
    expect((yield* inspect("a", 3)).label).toBe("Send");
    expect((yield* Effect.flip(inspect("b", 3))).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("gives the place of work that is done to the next at once", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    yield* waitFor(open("b"));
    const third = yield* Effect.forkChild(open("c"), { startImmediately: true });
    yield* Browsers.use((browsers) => browsers.close("a"));
    expect((yield* waitFor(Fiber.join(third))).address).toBe(FORM);
    expect(seen.running.size).toBe(2);
    expect((yield* Effect.flip(inspect("a", 3))).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("gives no browser to work that stopped waiting for one", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    yield* waitFor(open("b"));
    yield* Fiber.interrupt(yield* Effect.forkChild(open("c"), { startImmediately: true }));
    yield* TestClock.adjust("5 minutes");
    expect(seen.running.size).toBe(0);
    expect(seen.started).toBe(2);
  }).pipe(Effect.provide(layer));
});

it.effect("starts a new browser after one that crashed or does not answer", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    const target = yield* inspect("a", 3);
    const crash = Effect.flip(open("a", "https://shop.example/crash"));
    expect((yield* waitFor(crash)).code).toBe("vm_failed");
    expect(seen.running.size).toBe(0);

    yield* waitFor(open("a"));
    const click = Browsers.use((browsers) => browsers.click("a", target));
    // It has the same number and label, in a form that is empty again.
    expect((yield* waitFor(Effect.flip(click))).code).toBe("page_changed");

    const hanging = yield* Effect.forkChild(Effect.flip(open("a", "https://shop.example/hang")));
    yield* TestClock.adjust("75 seconds");
    expect((yield* Fiber.join(hanging)).code).toBe("vm_failed");
    yield* waitFor(open("a"));
    expect(seen.started).toBe(3);
  }).pipe(Effect.provide(layer));
});

it.effect("keeps its browser after a website that is slow, or a call that was interrupted", () => {
  const { seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    const slow = open("a", "https://shop.example/slow");
    expect((yield* waitFor(Effect.flip(slow))).code).toBe("page_unreadable");
    yield* Fiber.interrupt(yield* Effect.forkChild(slow, { startImmediately: true }));
    expect((yield* inspect("a", 3)).host).toBe("shop.example");
    expect(seen.started).toBe(1);
  }).pipe(Effect.provide(layer));
});

it.effect("acts only on the page and the elements that were inspected", () => {
  const { page, seen, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    yield* waitFor(open("a"));
    const name = yield* inspect("a", 1);
    const city = yield* inspect("a", 2);
    const send = yield* inspect("a", 3);
    expect(send).toMatchObject({ host: "shop.example", role: "button", label: "Send" });

    const values = [
      { target: name, value: "Ann" },
      { target: city, value: "Delft" },
    ];
    yield* waitFor(browsers.fill("a", values));
    yield* waitFor(browsers.press("a", city, "Enter"));
    const expected = ["fill 20 Ann", "fill 30 Delft", "press 30 Enter"];
    expect(seen.actions).toStrictEqual(expected);

    const click = Effect.flip(browsers.click("a", send));
    page.elements.set(40, { role: "button", name: "Pay" });
    expect((yield* click).code).toBe("page_changed");
    expect((yield* Effect.flip(browsers.press("a", send, "Enter"))).code).toBe("page_changed");
    page.elements.set(40, { role: "button", name: "Send" });
    page.address = "https://shop.example/other";
    expect((yield* click).code).toBe("page_changed");
    page.address = FORM;

    page.elements.delete(30);
    expect((yield* Effect.flip(browsers.fill("a", values))).code).toBe("page_changed");
    expect(seen.actions).toStrictEqual(expected);

    // Another website can use the same numbers inside the browser.
    page.loaderId = "second";
    expect((yield* click).code).toBe("page_changed");
    expect(seen.actions).toStrictEqual(expected);
  }).pipe(Effect.provide(layer));
});

it.effect(
  "says whether a click changed something, and clicks also what the mouse cannot reach",
  () => {
    const { page, seen, layer } = fakeBrowsers();
    page.elements.set(50, { role: "StaticText", name: "Choose" });
    return Effect.gen(function* () {
      const browsers = yield* Browsers;
      yield* waitFor(open("a"));
      const choose = yield* inspect("a", 4);
      expect((yield* waitFor(browsers.click("a", choose))).hasChanged).toBe(false);
      page.onClick = () => page.elements.set(50, { role: "StaticText", name: "Chosen" });
      const after = yield* waitFor(browsers.click("a", choose));
      expect(after.hasChanged).toBe(true);
      expect(after.text).toContain("4 'Chosen'");

      page.place = "covered";
      yield* waitFor(browsers.click("a", yield* inspect("a", 3)));
      expect(seen.actions).toStrictEqual(["click 50", "click 50", "click 40 without the mouse"]);
    }).pipe(Effect.provide(layer));
  },
);

it.effect("goes on in the window that a click opened, and closes the other", () => {
  const { page, layer } = fakeBrowsers();
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    yield* waitFor(open("a"));
    expect(page.tabs).toStrictEqual(["tab"]);
    page.onClick = () => {
      page.tabs.push("new tab");
      page.address = "https://shop.example/new";
      page.loaderId = "new";
    };
    const after = yield* waitFor(browsers.click("a", yield* inspect("a", 3)));
    expect(after.address).toBe("https://shop.example/new");
    expect(page.tabs).toStrictEqual(["new tab"]);
  }).pipe(Effect.provide(layer));
});

it.effect("answers no to what a page asks in a window, but may always leave it", () => {
  const { page, seen, layer } = fakeBrowsers();
  page.asksOnOpen = true;
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    expect(seen.actions).toStrictEqual(["no", "yes"]);
  }).pipe(Effect.provide(layer));
});

it.effect("fills in nothing when a dropdown does not have one of the values", () => {
  const { page, seen, layer } = fakeBrowsers();
  page.elements.set(30, { role: "combobox", name: "Size", options: ["Small", "Large"] });
  return Effect.gen(function* () {
    const browsers = yield* Browsers;
    expect((yield* waitFor(open("a"))).text).toContain("'Size' options=['Small', 'Large']");
    const fields = [
      { target: yield* inspect("a", 1), value: "Ann" },
      { target: yield* inspect("a", 2), value: "Huge" },
    ];
    expect((yield* Effect.flip(browsers.fill("a", fields))).code).toBe("action_impossible");
    expect(seen.actions).toStrictEqual([]);
  }).pipe(Effect.provide(layer));
});

it.effect("tells which texts are next to an element without a name", () => {
  const { page, layer } = fakeBrowsers();
  page.elements.set(30, { role: "textbox", name: "" });
  return Effect.gen(function* () {
    yield* waitFor(open("a"));
    const field = yield* inspect("a", 2);
    expect(field.nearby).toStrictEqual(["Name", "Send"]);
    expect((yield* inspect("a", 1)).nearby).toStrictEqual([]);

    page.elements.set(40, { role: "button", name: "Password" });
    const fill = Browsers.use((browsers) => browsers.fill("a", [{ target: field, value: "x" }]));
    expect((yield* Effect.flip(fill)).code).toBe("page_changed");
  }).pipe(Effect.provide(layer));
});

it.effect("never ends a long page in the middle of a number", () => {
  const { page, layer } = fakeBrowsers();
  page.elements.clear();
  for (let id = 1; id < 12; id += 1) {
    page.elements.set(id, { role: "StaticText", name: "x" });
  }
  // Nine lines of 5, then "10 'xx…'", so that the cut comes after the first "1" of "11".
  const before = 9 * "1 'x'\n".length + "10 ''\n".length;
  page.elements.set(10, { role: "StaticText", name: "x".repeat(24_000 - before - 1) });
  return Effect.gen(function* () {
    const { text, title, isCutOff } = yield* waitFor(open("a"));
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
