/**
 * Uses a website in browsers in VMs, to try it. Each key does the same steps at the same time:
 *
 *   pnpm --filter @clanki/vm browse '{"address": "https://example.com", "steps": [{"click": "link"}]}'
 *
 * A step is `{"click": element}`, `{"fill": {element: value}}` or `{"press": [element, key]}`. An element
 * is what its line has, such as `button 'Track'`. `"keys": 5` starts five. With `"stay": 60` the browsers stay a minute longer, to look at their memory.
 */
import { keySchema } from "@clanki/contracts/chats/browse";
import { getClankiHome, getVmFolder, loadCheckoutHome } from "@clanki/home";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { type BrowserPage, Browsers } from "../src/browser.ts";

const planSchema = Schema.fromJsonString(
  Schema.Struct({
    address: Schema.String,
    keys: Schema.optionalKey(Schema.Number),
    stay: Schema.optionalKey(Schema.Number),
    steps: Schema.optionalKey(
      Schema.Array(
        Schema.Union([
          Schema.Struct({ click: Schema.String }),
          Schema.Struct({ fill: Schema.Record(Schema.String, Schema.String) }),
          Schema.Struct({ press: Schema.Tuple([Schema.String, keySchema]) }),
        ]),
      ),
    ),
  }),
);
const {
  address,
  keys = 1,
  stay = 0,
  steps = [],
} = Schema.decodeUnknownSync(planSchema)(process.argv[2]);

const find = (key: string, { text }: BrowserPage, words: string) => {
  const line = text.split("\n").find((candidate) => candidate.includes(words));
  const element = Number.parseInt(line ?? "", 10);
  return Browsers.use(({ inspect }) => inspect(key, element));
};

const work = Effect.fnUntraced(function* (key: string) {
  const browsers = yield* Browsers;
  const show = (step: string, shown: BrowserPage) =>
    Console.log(
      `\n${key}, after ${Math.round(process.uptime())} s: ${step}\n${shown.address} (${shown.title})`,
      keys > 1 ? "" : `\n${shown.text}${shown.isCutOff ? "\nCut off" : ""}`,
    );
  let page = yield* browsers.open(key, address);
  yield* show("open", page);
  for (const step of steps) {
    if ("click" in step) {
      const target = yield* find(key, page, step.click);
      page = yield* browsers.click(key, target);
    } else if ("fill" in step) {
      const before = page;
      const fields = yield* Effect.forEach(Object.entries(step.fill), ([words, value]) =>
        Effect.map(find(key, before, words), (target) => ({ target, value })),
      );
      page = yield* browsers.fill(key, fields);
    } else {
      const target = yield* find(key, page, step.press[0]);
      page = yield* browsers.press(key, target, step.press[1]);
    }
    yield* show(JSON.stringify(step), page);
  }
  yield* Effect.sleep(`${stay} seconds`);
  yield* browsers.close(key);
});

loadCheckoutHome();
await Effect.forEach(
  Array.from({ length: keys }, (_, index) => `work-${index + 1}`),
  (key) =>
    work(key).pipe(
      Effect.result,
      Effect.flatMap((result) =>
        Result.isSuccess(result)
          ? Effect.void
          : Console.log(`\n${key} failed: ${result.failure.message}`),
      ),
    ),
  { concurrency: "unbounded", discard: true },
).pipe(
  Effect.provide(
    Browsers.layer({ getFolder: () => getVmFolder(getClankiHome()), onError: console.error }),
  ),
  Effect.runPromise,
);
