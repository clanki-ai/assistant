import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { PageUnreadable } from "./errors.ts";
import { type OpenProgram, Vm } from "./index.ts";

export const pageSchema = Schema.Struct({
  /** Where it ended up, which can differ from where it began. */
  address: Schema.String,
  title: Schema.String,
  text: Schema.String,
  /** Whether there was more text. */
  isCutOff: Schema.Boolean,
  links: Schema.Array(Schema.Struct({ text: Schema.String, address: Schema.String })),
});
export type Page = typeof pageSchema.Type;

const NO_PAGE: Page = { address: "", title: "", text: "", isCutOff: false, links: [] };

export const MAX_TEXT = 24_000;
const MAX_LINKS = 60;
const MAX_LINK_ADDRESS = 500;

/** Many pages first show nothing, or "Loading", and get their text later. */
const CHECK_EVERY = "500 millis";
const SETTLED_AFTER_MS = 2_500;
const STOP_WAITING_AFTER_MS = 20_000;
const TIME_LIMIT = "45 seconds";

/** What the page sends is from a stranger, and must not fill the memory of the server. */
export const MAX_MESSAGE_BYTES = 10_000_000;

/** Its input and output are those of the browser for DevTools, so nothing listens on a port. */
const BROWSER =
  'exec /headless-shell/headless-shell --no-sandbox --disable-gpu --window-size=1280,2000 --user-data-dir="$(mktemp -d)" --remote-debugging-pipe about:blank 3<&0 4>&1 >/dev/null 2>&1';

const READ = `(() => {
  const links = new Map();
  for (const { href, innerText } of document.links) {
    const text = innerText.replace(/\\s+/g, " ").trim().slice(0, 100);
    if (text && /^https?:/.test(href) && href.length <= ${MAX_LINK_ADDRESS} && !links.has(href)) {
      links.set(href, text);
    }
  }
  const text = (document.body?.innerText ?? "").replace(/\\n{3,}/g, "\\n\\n").trim();
  return {
    address: location.href,
    title: document.title.slice(0, 300),
    text: text.slice(0, ${MAX_TEXT}),
    isCutOff: text.length > ${MAX_TEXT},
    links: [...links].slice(0, ${MAX_LINKS}).map(([address, text]) => ({ text, address })),
  };
})()`;

const messageSchema = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Number),
    method: Schema.optionalKey(Schema.String),
    result: Schema.optionalKey(Schema.Unknown),
  }),
);
const targetSchema = Schema.Struct({ targetId: Schema.String });
const sessionSchema = Schema.Struct({ sessionId: Schema.String });
const navigationSchema = Schema.Struct({ errorText: Schema.optionalKey(Schema.String) });
/** Without a value while the page moves on to another one. */
const evaluationSchema = Schema.Struct({ result: Schema.Struct({ value: pageSchema }) });

/** What the VM itself answers for an address that is not public. */
const BLOCKED = '{"code":"network_policy_denied"';

const broken = () => new PageUnreadable("The browser stopped while it opened this page.");

/** Talks to the browser, one question after the other. */
function connect({ write, read }: OpenProgram) {
  let received = Buffer.alloc(0);
  let lastId = 0;

  const send = (method: string, params: object, sessionId?: string) => {
    lastId += 1;
    const message = JSON.stringify({ id: lastId, method, params, sessionId });
    return Effect.as(write(`${message}\0`), lastId);
  };

  const receive = Effect.gen(function* () {
    let end = received.indexOf(0);
    while (end < 0) {
      const piece = yield* read;
      if (piece === null || received.length > MAX_MESSAGE_BYTES) {
        return yield* Effect.fail(broken());
      }
      const from = received.length;
      received = Buffer.concat([received, piece]);
      end = received.indexOf(0, from);
    }
    const text = received.subarray(0, end).toString();
    received = received.subarray(end + 1);
    return yield* Effect.mapError(Schema.decodeUnknownEffect(messageSchema)(text), broken);
  });

  return Effect.fnUntraced(function* (method: string, params: object, sessionId?: string) {
    const id = yield* send(method, params, sessionId);
    for (;;) {
      const message = yield* receive;
      if (message.id === id) {
        return message.result;
      }
      // A page waits for ever for the answer to one.
      if (message.method === "Page.javascriptDialogOpening") {
        yield* send("Page.handleJavaScriptDialog", { accept: false }, sessionId);
      }
    }
  });
}

const parse =
  <A>(schema: Schema.Codec<A, unknown>) =>
  (value: unknown) =>
    Effect.mapError(Schema.decodeUnknownEffect(schema)(value), broken);

function explain(error: string): string {
  if (error.includes("ERR_NAME_NOT_RESOLVED")) {
    return "There is no website at this address.";
  }
  if (error.includes("ERR_ABORTED")) {
    return "This address gives a file to download, and not a page to read.";
  }
  return `The website did not answer (${error}).`;
}

/**
 * Opens a page in a new browser in the VM, without any sign-in, and gives what a visitor can read. The
 * whole page is from a stranger.
 */
export const readPage = Effect.fn("readPage")(function* (address: string) {
  // Otherwise the page would show its times in UTC, and nothing would say so.
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const browser = yield* Vm.use((vm) => vm.open("env", [`TZ=${timeZone}`, "sh", "-c", BROWSER]));
  const ask = connect(browser);
  const work = Effect.gen(function* () {
    const target = yield* ask("Target.createTarget", { url: "about:blank" });
    const { targetId } = yield* parse(targetSchema)(target);
    const attached = yield* ask("Target.attachToTarget", { targetId, flatten: true });
    const { sessionId } = yield* parse(sessionSchema)(attached);
    yield* ask("Page.enable", {}, sessionId);

    const navigation = yield* ask("Page.navigate", { url: address }, sessionId);
    const { errorText } = yield* parse(navigationSchema)(navigation);
    if (errorText) {
      return yield* Effect.fail(new PageUnreadable(explain(errorText)));
    }

    const startedAt = yield* Clock.currentTimeMillis;
    let page = NO_PAGE;
    let changedAt = startedAt;
    for (;;) {
      yield* Effect.sleep(CHECK_EVERY);
      const answer = yield* ask(
        "Runtime.evaluate",
        { expression: READ, returnByValue: true },
        sessionId,
      );
      const now = yield* Clock.currentTimeMillis;
      const next = Option.match(Schema.decodeUnknownOption(evaluationSchema)(answer), {
        onNone: () => NO_PAGE,
        onSome: ({ result }) => result.value,
      });
      if (next.text.startsWith(BLOCKED)) {
        return yield* Effect.fail(
          new PageUnreadable(
            "This address is not on the public internet, so Clanki does not open it.",
          ),
        );
      }
      if (next.text !== page.text || next.address !== page.address) {
        changedAt = now;
      }
      page = next;
      if (page.text && now - changedAt >= SETTLED_AFTER_MS) {
        return page;
      }
      if (now - startedAt >= STOP_WAITING_AFTER_MS) {
        return page.text
          ? page
          : yield* Effect.fail(new PageUnreadable("The page opened, but shows no text."));
      }
    }
  });
  return yield* Effect.timeoutOrElse(work, {
    duration: TIME_LIMIT,
    orElse: () => Effect.fail(new PageUnreadable("The page took too long to open.")),
  });
}, Effect.scoped);
