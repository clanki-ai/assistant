/**
 * A browser that stays open between calls, to fill in forms and click through a website. Each piece of
 * work has its own, in a VM of its own, so that none sees the pages or cookies of another.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { Key, Target } from "@clanki/contracts/chats/browse";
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

import {
  ActionImpossible,
  NoBrowserFree,
  PageChanged,
  PageUnreadable,
  VmFailed,
  type VmUnsupported,
} from "./errors.ts";
import type { OpenProgram, StartVm, VmSettings } from "./index.ts";
import { startMicrosandbox } from "./microsandbox.ts";
import { MAX_MESSAGE_BYTES, MAX_TEXT } from "./read-page.ts";

export type BrowserPage = {
  /** Where it ended up, which can differ from where it began. */
  address: string;
  title: string;
  /**
   * A line for each element: its number, `[i]` when a visitor can use it, its role, its label, and the
   * value of a field. An element keeps its number, and no other element of this browser gets it.
   */
  text: string;
  /** Whether there was more text. */
  isCutOff: boolean;
};

/** `hasChanged` tells apart a click that did nothing, which the page itself does not show. */
export type UsedPage = BrowserPage & { hasChanged: boolean };

export type Field = { target: Target; value: string };

/** The page that was open is gone after `VmFailed`, and the next `open` starts a new browser. */
type Failure = NoBrowserFree | PageChanged | PageUnreadable | VmFailed | VmUnsupported;

const MAX_BROWSERS = 4;
const MEMORY_MIB = 256;
/** Somebody can be waiting for the answer. */
const PLACE_LIMIT = "1 minute";

/** The release 1.0.11 of 2026-12-25. */
const IMAGE =
  "docker.io/lightpanda/browser@sha256:a289d34334a95307e8143d3925cd1d5fe80c55321d0daac00dafba535147bb8d";

/**
 * The page with the filled in form is lost when it stops, so this gives the user time to notice and
 * answer an approval. Longer would keep some 335 MB, and the place of another piece of work.
 */
const IDLE_TIME: Duration.Input = "5 minutes";

const OPEN_LIMIT_MS = 20_000;
/** A page that keeps loading is given as it is by then. */
const SETTLE_LIMIT_MS = 10_000;
/** The browser itself ends a script of a page that runs for 30 seconds. */
const TIME_LIMIT = "75 seconds";

const MAX_LABEL = 200;

/** A page can show more long after it says that it has loaded, such as when it first waits for a frame. */
const LOOK_AGAIN_EVERY = "1 second";
const LOOK_AGAIN_TIMES = 12;

/** `evaluate` runs only `MARK_TEXT`. */
const TOOLS = "goto,tree,nodeDetails,getUrl,waitForState,click,fill,press,evaluate";

const TEXT_ROLE = "StaticText";
const MARK = "data-clanki-click";
const toWords = (text: string) => text.replaceAll(/\s+/g, " ").trim();

/**
 * Lightpanda clicks only on elements, and leaves out some that are nothing but their text, such as the
 * label of a hidden checkbox. So this marks what is around a text. It must find the text as often as the
 * tree of the page has it there, because otherwise it could be another one.
 */
const markText = (input: { within: string | null; text: string; index: number; count: number }) =>
  `(({ within, text, index, count }) => {
  for (const old of document.querySelectorAll("[${MARK}]")) old.removeAttribute("${MARK}");
  const root = within === null ? document.body : document.querySelector(within);
  if (!root) return "none";
  const found = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode;
    if (data.replace(/\\s+/g, " ").trim() === text && parentElement.checkVisibility()) found.push(parentElement);
  }
  if (found.length !== count) return "none";
  found[index].setAttribute("${MARK}", "");
  return "marked";
})(${JSON.stringify(input)})`;

const answerSchema = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Unknown),
    result: Schema.optionalKey(
      Schema.Struct({
        content: Schema.optionalKey(Schema.Array(Schema.Struct({ text: Schema.String }))),
        _meta: Schema.optionalKey(
          Schema.Struct({ "io.lightpanda/errorCode": Schema.optionalKey(Schema.String) }),
        ),
      }),
    ),
  }),
);
type Answer = typeof answerSchema.Type;

const detailsSchema = Schema.fromJsonString(
  Schema.Struct({
    role: Schema.String,
    name: Schema.optionalKey(Schema.String),
    /** Its first match is this element. */
    selector: Schema.optionalKey(Schema.String),
  }),
);

const stopped = (cause?: unknown) =>
  new VmFailed("The browser stopped, and its page is gone. Open the address again.", { cause });
const noPage = () => new PageChanged("No page is open any more. Open the address again.");

/** The first line is the page itself: `1 RootWebArea 'Title'`. */
const ROOT = /^\d+ RootWebArea(?: '(.*)')?\n?/;

/** What a line of the page names, without the value of a field. */
const NAME = /^ *\d+(?: \[[^\]]*\])?(?: [\w-]+)? '(.*?)'(?= value=| options=| \[|$)/;

const isText = (text: string | undefined) => text !== undefined && text.trim() !== "";

function findTextNearby(tree: string, element: number): string[] {
  const lines = tree.replace(ROOT, "").split("\n");
  const index = lines.findIndex((line) => Number.parseInt(line, 10) === element);
  const names = lines.map((line) => NAME.exec(line)?.[1]);
  return [names.slice(0, index).findLast(isText), names.slice(index + 1).find(isText)].flatMap(
    (text) => (text === undefined ? [] : [text.slice(0, MAX_LABEL)]),
  );
}

type Line = { element: number; depth: number; role: string; name: string };
const LINE = /^( *)(\d+)(?: \[[^\]]*\])?(?: ([\w-]+))?(?: '(.*)')?/;

/** A text has no role in the tree. */
const readLines = (tree: string): Line[] =>
  tree.split("\n").flatMap((line) => {
    const [, indent, element, role = "", name = ""] = LINE.exec(line) ?? [];
    return indent === undefined
      ? []
      : [{ element: Number(element), depth: indent.length, role, name: toWords(name) }];
  });

function explain(message: string): string {
  return message.includes("CouldntResolveHost")
    ? "There is no website at this address."
    : `The website did not answer (${message}).`;
}

/**
 * Answers go through a queue, because a call that is interrupted while it reads would take a piece of
 * the next answer with it.
 */
const receiveAnswers = Effect.fnUntraced(function* ({ read }: OpenProgram) {
  const answers = yield* Queue.unbounded<Answer, VmFailed>();
  let received = Buffer.alloc(0);
  const receive = Effect.gen(function* () {
    for (;;) {
      const piece = yield* read;
      if (piece === null || received.length > MAX_MESSAGE_BYTES) {
        return yield* Effect.fail(stopped());
      }
      received = Buffer.concat([received, piece]);
      for (let end = received.indexOf("\n"); end >= 0; end = received.indexOf("\n")) {
        const line = received.subarray(0, end).toString();
        received = received.subarray(end + 1);
        const answer = Schema.decodeUnknownEffect(answerSchema)(line);
        yield* Queue.offer(answers, yield* Effect.mapError(answer, stopped));
      }
    }
  });
  yield* Effect.forkScoped(
    Effect.catchTag(receive, "VmFailed", (error) => Queue.fail(answers, stopped(error))),
  );
  return answers;
});

/** Talks to the MCP server that Lightpanda has itself, over its input and output. */
const startBrowser = Effect.fnUntraced(function* (start: StartVm) {
  const { open } = yield* start;
  // Otherwise pages would show their times in UTC, and nothing would say so.
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const program = yield* open("env", [
    "LIGHTPANDA_DISABLE_TELEMETRY=true",
    "lightpanda",
    "mcp",
    "--timezone",
    timeZone,
    "--tools",
    TOOLS,
  ]);
  const answers = yield* receiveAnswers(program);
  let lastId = 0;

  const ask = Effect.fnUntraced(function* (method: string, params: object) {
    lastId += 1;
    const id = lastId;
    const message = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    yield* Effect.mapError(program.write(`${message}\n`), stopped);
    for (;;) {
      const answer = yield* Queue.take(answers);
      if (answer.id === id) {
        return answer.result ?? (yield* Effect.fail(stopped()));
      }
    }
  });

  const use = Effect.fnUntraced(function* (name: string, input: object) {
    const { content = [], _meta } = yield* ask("tools/call", { name, arguments: input });
    return {
      text: content.map(({ text }) => text).join("\n"),
      error: _meta?.["io.lightpanda/errorCode"] ?? null,
    };
  });

  yield* ask("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "clanki", version: "0" },
  });

  const browser = randomUUID();
  const turn = yield* Semaphore.make(1);

  const readTree = Effect.gen(function* () {
    const { text, error } = yield* use("tree", {});
    return error === null ? text : yield* Effect.fail(noPage());
  });

  /** What the AI saw last. */
  let shown = "";
  const show = Effect.fnUntraced(function* (tree: string) {
    shown = tree;
    const { text: address } = yield* use("getUrl", {});
    const text = tree.replace(ROOT, "").trimEnd();
    const page: BrowserPage = {
      address,
      title: ROOT.exec(tree)?.[1] ?? "",
      // Half a number would be the number of another element.
      text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT).replace(/\n *\d*$/, "") : text,
      isCutOff: text.length > MAX_TEXT,
    };
    return page;
  });
  const settle = use("waitForState", { state: "networkidle", timeout: SETTLE_LIMIT_MS });
  const read = Effect.andThen(settle, Effect.flatMap(readTree, show));

  /** Nobody looks again at what they saw already, so this waits a while for something new. */
  const look = Effect.gen(function* () {
    yield* settle;
    let tree = yield* readTree;
    for (let count = 0; tree === shown && count < LOOK_AGAIN_TIMES; count += 1) {
      yield* Effect.sleep(LOOK_AGAIN_EVERY);
      tree = yield* readTree;
    }
    return yield* show(tree);
  });

  const inspect = Effect.fnUntraced(function* (element: number) {
    const tree = yield* readTree;
    // Lightpanda still finds an element that the page removed or hid, and would click it.
    if (!new RegExp(`^ *${element}(?: |$)`, "m").test(tree)) {
      return yield* Effect.fail(new PageChanged(`The page has no element ${element} now.`));
    }
    const details = yield* use("nodeDetails", { backendNodeId: element });
    const { role, name = "" } = yield* Effect.mapError(
      Schema.decodeUnknownEffect(detailsSchema)(details.text),
      () => new PageChanged(`The page has no element ${element} now.`),
    );
    const { text: address } = yield* use("getUrl", {});
    const target: Target = {
      browser,
      element,
      address,
      host: URL.parse(address)?.host ?? "",
      role,
      label: name.slice(0, MAX_LABEL),
      nearby: name.trim() === "" ? findTextNearby(tree, element) : [],
    };
    return target;
  });

  const check = Effect.fnUntraced(function* (target: Target) {
    if (!isDeepStrictEqual(yield* inspect(target.element), target)) {
      return yield* Effect.fail(
        new PageChanged(
          `The page changed, and element ${target.element} is not the same any more.`,
        ),
      );
    }
  });

  /** Where to click for a text, which cannot be clicked on itself. */
  const findAround = Effect.fnUntraced(function* ({ element, label }: Target) {
    const lines = readLines(yield* readTree);
    const position = lines.findIndex((line) => line.element === element);
    let first = 0;
    let within: string | null = null;
    let { depth = 0 } = lines[position] ?? {};
    // The closest element that has a selector, so that the same text elsewhere does not count.
    for (let index = position - 1; index > 0 && within === null; index -= 1) {
      const line = lines[index];
      if (line && line.depth < depth) {
        depth = line.depth;
        const { text } = yield* use("nodeDetails", { backendNodeId: line.element });
        within =
          Option.getOrNull(Schema.decodeUnknownOption(detailsSchema)(text))?.selector ?? null;
        first = within === null ? 0 : index;
      }
    }
    const length = lines
      .slice(first + 1)
      .findIndex((line) => within !== null && line.depth <= depth);
    const inside = lines.slice(first + 1, length === -1 ? undefined : first + 1 + length);
    const text = toWords(label);
    const same = inside.filter(({ role, name }) => role === "" && name === text);
    const { text: outcome } = yield* use("evaluate", {
      script: markText({
        within,
        text,
        index: same.findIndex((line) => line.element === element),
        count: same.length,
      }),
    });
    return outcome === "marked"
      ? { selector: `[${MARK}]` }
      : yield* Effect.fail(
          new ActionImpossible(
            `Clanki cannot tell where the text of element ${element} is on the page. Click on something around it instead.`,
          ),
        );
  });

  const act = Effect.fnUntraced(function* (
    tool: "click" | "fill" | "press",
    target: Target,
    input: object,
  ) {
    const { element, role } = target;
    const place =
      tool === "click" && role === TEXT_ROLE
        ? yield* findAround(target)
        : { backendNodeId: element };
    const { error } = yield* use(tool, { ...input, ...place });
    // Other errors are about the page that came after it.
    if (error === "invalid_node_type" || error === "node_not_found") {
      return yield* Effect.fail(
        new ActionImpossible(`This is not possible with element ${element} (${role}).`),
      );
    }
  });

  const readAfter = Effect.fnUntraced(function* () {
    const before = shown;
    const page = yield* read;
    const used: UsedPage = { ...page, hasChanged: shown !== before };
    return used;
  });

  return {
    /** One call at a time. A browser that does not answer is of no use to the calls that wait. */
    inTurn: <A, E>(work: Effect.Effect<A, E>) =>
      work.pipe(
        Effect.timeoutOrElse({
          duration: TIME_LIMIT,
          orElse: () => Effect.andThen(Queue.fail(answers, stopped()), Effect.fail(stopped())),
        }),
        Semaphore.withPermit(turn),
      ),
    open: Effect.fnUntraced(function* (address: string) {
      const { text, error } = yield* use("goto", { url: address, timeout: OPEN_LIMIT_MS });
      // Such as "not found", of which the website has a page.
      if (error !== null && error !== "http_error") {
        return yield* Effect.fail(new PageUnreadable(explain(text)));
      }
      const page = yield* read;
      return page.text
        ? page
        : yield* Effect.fail(new PageUnreadable("The page opened, but shows no text."));
    }),
    look,
    inspect,
    click: Effect.fnUntraced(function* (target: Target) {
      yield* check(target);
      yield* act("click", target, {});
      return yield* readAfter();
    }),
    fill: Effect.fnUntraced(function* (fields: readonly Field[]) {
      yield* Effect.forEach(fields, ({ target }) => check(target));
      yield* Effect.forEach(fields, ({ target, value }) => act("fill", target, { value }));
      return yield* read;
    }),
    press: Effect.fnUntraced(function* (target: Target, key: Key) {
      yield* check(target);
      yield* act("press", target, { key });
      return yield* readAfter();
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
    /** The page once it differs from what was given last, or as it is after a while. */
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
    Browsers.layerOf((name) =>
      startMicrosandbox(settings, { name, image: IMAGE, memoryMib: MEMORY_MIB }),
    );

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
