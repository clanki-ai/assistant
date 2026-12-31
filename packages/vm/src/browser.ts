/**
 * A browser that stays open between calls, to fill in forms and click through a website. Each piece of
 * work has its own, in a VM of its own, so that none sees the pages or cookies of another.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { Key, Target } from "@clanki/contracts/chats/browse";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as RcMap from "effect/RcMap";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";

import { connect, getChromium } from "./devtools.ts";
import {
  ActionImpossible,
  NoBrowserFree,
  PageChanged,
  PageUnreadable,
  VmFailed,
  type VmUnsupported,
} from "./errors.ts";
import { type StartVm, startVm, type VmSettings } from "./index.ts";
import { CLICK, FILL, FIND_PLACE, FOCUS, SUMMARY } from "./page-scripts.ts";
import { type Line, readTree, toWords, treeSchema, writeLine } from "./page-tree.ts";
import { explain, MAX_TEXT } from "./read-page.ts";

export type BrowserPage = {
  /** Where it ended up, which can differ from where it began. */
  address: string;
  title: string;
  /**
   * A line for each element: its number, `[i]` when it is a control, its role, its label, and the
   * value of a field. An element keeps its number, and no other element of this browser gets it.
   */
  text: string;
  /** Whether there was more text. */
  isCutOff: boolean;
};

/** `hasChanged` tells apart an action that did nothing. */
export type UsedPage = BrowserPage & { hasChanged: boolean };

export type Field = { target: Target; value: string };

/** The page that was open is gone after `VmFailed`, and the next `open` starts a new browser. */
type Failure = NoBrowserFree | PageChanged | PageUnreadable | VmFailed | VmUnsupported;

/** Each takes some 750 MB. */
const MAX_BROWSERS = 2;
/** Somebody can be waiting for the answer. */
const PLACE_LIMIT = "1 minute";

/**
 * The page with the filled in form is lost when it stops, so this gives the user time to notice and
 * answer an approval. Longer would keep the memory, and the place of another piece of work.
 */
const IDLE_TIME: Duration.Input = "5 minutes";

const OPEN_LIMIT = "20 seconds";
const CHECK_EVERY = "250 millis";
/** After the last change, when the page loads nothing any more. */
const QUIET_MS = 500;
/** Some pages keep a request open for as long as they are. */
const QUIET_WHILE_LOADING_MS = 2_500;
/** A page that keeps changing is given as it is by then. */
const SETTLE_LIMIT_MS = 10_000;
/** Something can be on top of an element for a moment, such as a sign that the page is loading. */
const COVERED_LIMIT_MS = 3_000;
const TIME_LIMIT = "75 seconds";

/** The tree of a very long page is 10 MB. */
const MAX_MESSAGE_BYTES = 40_000_000;
const MAX_LABEL = 200;

const KEY_CODES: Record<Key, number> = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
};

const targetsSchema = Schema.Struct({
  targetInfos: Schema.Array(Schema.Struct({ targetId: Schema.String, type: Schema.String })),
});
const createdSchema = Schema.Struct({ targetId: Schema.String });
const attachedSchema = Schema.Struct({ sessionId: Schema.String });
const frameSchema = Schema.Struct({
  frameTree: Schema.Struct({
    frame: Schema.Struct({
      id: Schema.String,
      loaderId: Schema.String,
      url: Schema.String,
      urlFragment: Schema.optionalKey(Schema.String),
    }),
  }),
});
const navigationSchema = Schema.Struct({ errorText: Schema.optionalKey(Schema.String) });
const worldSchema = Schema.Struct({ executionContextId: Schema.Number });
const nodeSchema = Schema.Struct({ object: Schema.Struct({ objectId: Schema.String }) });
const resultOf = <A>(value: Schema.Codec<A, unknown>) =>
  Schema.Struct({ result: Schema.Struct({ value }) });
const summarySchema = resultOf(Schema.String);
const placeSchema = resultOf(
  Schema.Union([
    Schema.Struct({ x: Schema.Number, y: Schema.Number }),
    Schema.Literals(["covered", "none"]),
  ]),
);
const focusSchema = resultOf(Schema.Boolean);
const clickedSchema = resultOf(Schema.Literal(true));
const fillSchema = resultOf(Schema.Literals(["type", "done", "impossible"]));
const requestSchema = Schema.Struct({ requestId: Schema.String });

const noPage = () => new PageChanged("No page is open any more. Open the address again.");
const gone = (element: number) => new PageChanged(`The page has no element ${element} now.`);
const impossible = ({ element, role }: Target) =>
  new ActionImpossible(`This is not possible with element ${element} (${role}).`);

type OpenPage = {
  address: string;
  title: string;
  lines: ReadonlyArray<Line & { element: number }>;
  text: string;
};

const isText = (text: string) => text !== "";

function findTextNearby(lines: OpenPage["lines"], index: number): string[] {
  const names = lines.map(({ name }) => name);
  return [names.slice(0, index).findLast(isText), names.slice(index + 1).find(isText)].flatMap(
    (text) => (text === undefined ? [] : [text.slice(0, MAX_LABEL)]),
  );
}

const startBrowser = Effect.fnUntraced(function* (start: StartVm) {
  const { open } = yield* start;
  const loading = new Set<string>();
  let session = "";
  const program = yield* open(...getChromium(1000));
  const { ask, end } = yield* connect(program, {
    maxBytes: MAX_MESSAGE_BYTES,
    onEvent: ({ method, params, sessionId }) => {
      const request = Schema.decodeUnknownOption(requestSchema)(params);
      if (sessionId !== session || Option.isNone(request)) {
        return;
      }
      const { requestId } = request.value;
      if (method === "Network.requestWillBeSent") {
        loading.add(requestId);
      } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
        loading.delete(requestId);
      }
    },
  });

  const tell = (method: string, params?: object) =>
    Effect.suspend(() => ask(method, params, session));
  /** Nothing when the browser could not do it, also because the page is moving on to another one. */
  const get = <A>(schema: Schema.Codec<A, unknown>, method: string, params?: object) =>
    Effect.map(tell(method, params), Schema.decodeUnknownOption(schema));

  let tab = "";
  const useTab = Effect.fnUntraced(function* (targetId: string) {
    const answer = yield* ask("Target.attachToTarget", { targetId, flatten: true });
    const attached = Schema.decodeUnknownOption(attachedSchema)(answer);
    if (Option.isSome(attached)) {
      tab = targetId;
      session = attached.value.sessionId;
      loading.clear();
      yield* tell("Page.enable");
      yield* tell("Network.enable", { maxTotalBufferSize: 0 });
    }
  });
  const closeOtherTabs = Effect.fnUntraced(function* (tabs: readonly string[]) {
    yield* Effect.forEach(
      tabs.filter((targetId) => targetId !== tab),
      (targetId) => ask("Target.closeTarget", { targetId }),
    );
  });
  const listTabs = Effect.map(ask("Target.getTargets"), (answer) =>
    Option.match(Schema.decodeUnknownOption(targetsSchema)(answer), {
      onNone: () => [],
      onSome: ({ targetInfos }) =>
        targetInfos.filter(({ type }) => type === "page").map(({ targetId }) => targetId),
    }),
  );
  /** Only one page is open at a time, so a link that opens a new window replaces the page. */
  const followNewTab = Effect.gen(function* () {
    const tabs = yield* listTabs;
    const newest = tabs.find((targetId) => targetId !== tab);
    if (newest !== undefined) {
      yield* useTab(newest);
      yield* closeOtherTabs(tabs);
    }
  });

  const created = yield* ask("Target.createTarget", { url: "about:blank" });
  yield* Option.match(Schema.decodeUnknownOption(createdSchema)(created), {
    onNone: () => end,
    onSome: ({ targetId }) => useTab(targetId),
  });
  yield* closeOtherTabs(yield* listTabs);

  const browser = randomUUID();
  const turn = yield* Semaphore.make(1);

  // The numbers of Chromium begin again on another website.
  let numbered = { loaderId: "", elements: new Map<number, number>() };
  let lastElement = 0;
  const getNumber = (node: number) => {
    const known = numbered.elements.get(node);
    if (known !== undefined) {
      return known;
    }
    lastElement += 1;
    numbered.elements.set(node, lastElement);
    return lastElement;
  };

  const getFrame = Effect.map(
    get(frameSchema, "Page.getFrameTree"),
    Option.map(({ frameTree }) => frameTree.frame),
  );
  const read: Effect.Effect<OpenPage, VmFailed> = Effect.suspend(() =>
    Effect.gen(function* () {
      const frame = yield* getFrame;
      const tree = yield* get(treeSchema, "Accessibility.getFullAXTree");
      const after = yield* getFrame;
      if (
        Option.isNone(frame) ||
        Option.isNone(tree) ||
        Option.isNone(after) ||
        after.value.loaderId !== frame.value.loaderId
      ) {
        yield* Effect.sleep(CHECK_EVERY);
        return yield* read;
      }
      const { loaderId, url, urlFragment = "" } = after.value;
      if (numbered.loaderId !== loaderId) {
        numbered = { loaderId, elements: new Map() };
      }
      const { title, lines } = readTree(tree.value.nodes);
      const numberedLines = lines.map((line) => ({ ...line, element: getNumber(line.node) }));
      return {
        address: `${url}${urlFragment}`,
        title,
        lines: numberedLines,
        text: numberedLines.map((line) => writeLine(line, line.element)).join("\n"),
      };
    }),
  );

  const summarize = Effect.map(
    get(summarySchema, "Runtime.evaluate", { expression: SUMMARY, returnByValue: true }),
    Option.match({ onNone: () => null, onSome: ({ result }) => result.value }),
  );
  /** Waits until the page stops changing, because much of it often comes after it has loaded. */
  const settle = Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;
    let changedAt = startedAt;
    let summary: string | null = null;
    for (;;) {
      yield* followNewTab;
      const next = yield* summarize;
      const now = yield* Clock.currentTimeMillis;
      if (next === null || next !== summary) {
        changedAt = now;
      }
      summary = next;
      const quiet = loading.size === 0 ? QUIET_MS : QUIET_WHILE_LOADING_MS;
      if (now - changedAt >= quiet || now - startedAt >= SETTLE_LIMIT_MS) {
        return;
      }
      yield* Effect.sleep(CHECK_EVERY);
    }
  });

  const show = ({ address, title, text }: OpenPage): BrowserPage => ({
    address,
    title,
    // Half a number would be the number of another element.
    text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT).replace(/\n *\d*$/, "") : text,
    isCutOff: text.length > MAX_TEXT,
  });
  const look = Effect.andThen(settle, Effect.map(read, show));

  const describe = ({ address, lines }: OpenPage, element: number) => {
    const index = lines.findIndex((line) => line.element === element);
    const line = lines[index];
    if (!line) {
      return Effect.fail(gone(element));
    }
    const target: Target = {
      browser,
      element,
      address,
      host: URL.parse(address)?.host ?? "",
      role: line.role,
      label: line.name.slice(0, MAX_LABEL),
      nearby: line.name === "" ? findTextNearby(lines, index) : [],
    };
    return Effect.succeed({ target, line });
  };

  const check = Effect.fnUntraced(function* (page: OpenPage, target: Target) {
    const now = yield* describe(page, target.element);
    if (!isDeepStrictEqual(now.target, target)) {
      return yield* Effect.fail(
        new PageChanged(
          `The page changed, and element ${target.element} is not the same any more.`,
        ),
      );
    }
    return now.line;
  });

  /** Gives a way to run scripts on an element or a text. */
  const find = Effect.fnUntraced(function* ({ node }: Line, { element }: Target) {
    const frame = yield* getFrame;
    const world = Option.isNone(frame)
      ? Option.none()
      : yield* get(worldSchema, "Page.createIsolatedWorld", { frameId: frame.value.id });
    const found = Option.isNone(world)
      ? Option.none()
      : yield* get(nodeSchema, "DOM.resolveNode", {
          backendNodeId: node,
          executionContextId: world.value.executionContextId,
        });
    if (Option.isNone(found)) {
      return yield* Effect.fail(gone(element));
    }
    const { objectId } = found.value.object;
    return Effect.fnUntraced(function* <A>(
      schema: Schema.Codec<{ result: { value: A } }, unknown>,
      functionDeclaration: string,
      ...args: readonly string[]
    ) {
      const answer = yield* get(schema, "Runtime.callFunctionOn", {
        objectId,
        functionDeclaration,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      });
      return Option.isSome(answer) ? answer.value.result.value : yield* Effect.fail(gone(element));
    });
  });

  const pressKey = Effect.fnUntraced(function* (key: Key | "Backspace") {
    const code = key === "Backspace" ? 8 : KEY_CODES[key];
    const event = { key, code: key, windowsVirtualKeyCode: code };
    const text = key === "Enter" ? { text: "\r" } : {};
    yield* tell("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
    yield* tell("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  });

  const click = Effect.fnUntraced(function* (line: Line, target: Target) {
    const run = yield* find(line, target);
    const startedAt = yield* Clock.currentTimeMillis;
    let place = yield* run(placeSchema, FIND_PLACE);
    while (place === "covered" && (yield* Clock.currentTimeMillis) - startedAt < COVERED_LIMIT_MS) {
      yield* Effect.sleep(CHECK_EVERY);
      place = yield* run(placeSchema, FIND_PLACE);
    }
    if (place === "covered" || place === "none") {
      yield* run(clickedSchema, CLICK);
      return;
    }
    const mouse = { ...place, button: "left", clickCount: 1 };
    yield* tell("Input.dispatchMouseEvent", { ...place, type: "mouseMoved" });
    yield* tell("Input.dispatchMouseEvent", { ...mouse, type: "mousePressed" });
    yield* tell("Input.dispatchMouseEvent", { ...mouse, type: "mouseReleased" });
  });

  const fill = Effect.fnUntraced(function* (line: Line, target: Target, value: string) {
    const run = yield* find(line, target);
    const outcome = yield* run(fillSchema, FILL, value);
    if (outcome === "impossible") {
      return yield* Effect.fail(impossible(target));
    }
    if (outcome === "type") {
      yield* value === "" ? pressKey("Backspace") : tell("Input.insertText", { text: value });
    }
  });

  const showAfter = Effect.fnUntraced(function* (before: OpenPage) {
    yield* settle;
    const page = yield* read;
    const used: UsedPage = {
      ...show(page),
      hasChanged: page.text !== before.text || page.address !== before.address,
    };
    return used;
  });

  return {
    /** One call at a time. */
    inTurn: <A, E>(work: Effect.Effect<A, E>) =>
      work.pipe(
        Effect.timeoutOrElse({ duration: TIME_LIMIT, orElse: () => end }),
        Semaphore.withPermit(turn),
      ),
    open: Effect.fnUntraced(function* (address: string) {
      const navigation = yield* Effect.timeoutOption(
        get(navigationSchema, "Page.navigate", { url: address }),
        OPEN_LIMIT,
      );
      if (Option.isNone(navigation)) {
        yield* tell("Page.stopLoading");
        return yield* Effect.fail(new PageUnreadable("The website took too long to answer."));
      }
      const errorText = Option.getOrUndefined(navigation.value)?.errorText;
      if (errorText) {
        return yield* Effect.fail(new PageUnreadable(explain(errorText)));
      }
      const page = yield* look;
      return page.text
        ? page
        : yield* Effect.fail(new PageUnreadable("The page opened, but shows no text."));
    }),
    look,
    inspect: (element: number) =>
      Effect.flatMap(read, (page) => Effect.map(describe(page, element), ({ target }) => target)),
    click: Effect.fnUntraced(function* (target: Target) {
      const page = yield* read;
      yield* click(yield* check(page, target), target);
      return yield* showAfter(page);
    }),
    fill: Effect.fnUntraced(function* (fields: readonly Field[]) {
      const page = yield* read;
      const found = yield* Effect.forEach(fields, ({ target, value }) =>
        Effect.map(check(page, target), (line) => ({ line, target, value })),
      );
      const wrong = found.find(
        ({ line: { options }, value }) => options.length > 0 && !options.includes(toWords(value)),
      );
      if (wrong) {
        return yield* Effect.fail(
          new ActionImpossible(
            `Nothing was filled in: element ${wrong.target.element} has no option "${wrong.value}".`,
          ),
        );
      }
      yield* Effect.forEach(found, ({ line, target, value }) => fill(line, target, value));
      return yield* look;
    }),
    press: Effect.fnUntraced(function* (target: Target, key: Key) {
      const page = yield* read;
      const run = yield* find(yield* check(page, target), target);
      if (!(yield* run(focusSchema, FOCUS))) {
        return yield* Effect.fail(impossible(target));
      }
      yield* pressKey(key);
      return yield* showAfter(page);
    }),
  };
});

/**
 * `key` names the piece of work, such as a chat. Its calls run one after the other, in one browser that
 * begins with `open`. Everything on a page is from a stranger.
 */
export class Browsers extends Context.Service<
  Browsers,
  {
    /** Waits a while when the browsers of other work take all places. */
    readonly open: (key: string, address: string) => Effect.Effect<BrowserPage, Failure>;
    /** The page as it is now, for what came later. */
    readonly look: (key: string) => Effect.Effect<BrowserPage, Failure>;
    /** What a number is now. Changes nothing. */
    readonly inspect: (key: string, element: number) => Effect.Effect<Target, Failure>;
    readonly click: (
      key: string,
      target: Target,
    ) => Effect.Effect<UsedPage, Failure | ActionImpossible>;
    /** Fills nothing when one of the elements changed. */
    readonly fill: (
      key: string,
      fields: readonly Field[],
    ) => Effect.Effect<BrowserPage, Failure | ActionImpossible>;
    readonly press: (
      key: string,
      target: Target,
      name: Key,
    ) => Effect.Effect<UsedPage, Failure | ActionImpossible>;
    /** For work that is done, so that other work need not wait until this browser was idle. */
    readonly close: (key: string) => Effect.Effect<void>;
  }
>()("@clanki/vm/Browsers") {
  static readonly layer = (settings: VmSettings) =>
    Browsers.layerOf((name) => startVm(settings, name));

  /** @internal Exported for its tests. */
  static readonly layerOf = (start: (name: string) => StartVm) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        // Not named after the key, so that a new VM replaces what a crash left behind.
        const names = yield* Queue.unbounded<string>();
        yield* Queue.offerAll(
          names,
          Array.from({ length: MAX_BROWSERS }, (_, index) => `clanki-browser-${index + 1}`),
        );
        const takeName = Effect.timeoutOrElse(Queue.take(names), {
          duration: PLACE_LIMIT,
          orElse: () => Effect.fail(new NoBrowserFree()),
        });
        const browsers = yield* RcMap.make({
          lookup: (_key: string) =>
            Effect.acquireRelease(takeName, (name) => Queue.offer(names, name), {
              interruptible: true,
            }).pipe(Effect.flatMap((name) => startBrowser(start(name)))),
          idleTimeToLive: IDLE_TIME,
        });
        type Browser = Effect.Success<ReturnType<typeof startBrowser>>;

        const begin = (key: string) =>
          // Otherwise it would keep the failure, or start a VM that nobody waits for any more.
          Effect.onError(RcMap.get(browsers, key), () => RcMap.invalidate(browsers, key));
        const resume = Effect.fnUntraced(function* (key: string) {
          const browser = yield* RcMap.getOption(browsers, key);
          return Option.isSome(browser) ? browser.value : yield* Effect.fail(noPage());
        });
        const run = <A, E1, E2>(
          key: string,
          getBrowser: Effect.Effect<Browser, E1, Scope.Scope>,
          work: (browser: Browser) => Effect.Effect<A, E2>,
        ) =>
          Effect.flatMap(getBrowser, (browser) =>
            Effect.tapError(browser.inTurn(work(browser)), (error) =>
              error instanceof VmFailed ? RcMap.invalidate(browsers, key) : Effect.void,
            ),
          ).pipe(Effect.scoped);

        return {
          open: (key, address) => run(key, begin(key), ({ open }) => open(address)),
          close: (key) => RcMap.invalidate(browsers, key),
          look: (key) => run(key, resume(key), ({ look }) => look),
          inspect: (key, element) => run(key, resume(key), ({ inspect }) => inspect(element)),
          click: (key, target) => run(key, resume(key), ({ click }) => click(target)),
          fill: (key, fields) => run(key, resume(key), ({ fill }) => fill(fields)),
          press: (key, target, name) => run(key, resume(key), ({ press }) => press(target, name)),
        };
      }),
    );
}
