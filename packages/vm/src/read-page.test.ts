import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import { afterEach, vi } from "vite-plus/test";

import { type RunningVm, Vm } from "./index.ts";
import { readPage } from "./read-page.ts";

const parseQuestion = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ id: Schema.Number, method: Schema.String })),
);

afterEach(() => {
  vi.unstubAllEnvs();
});

const run = () => Effect.die(new Error("Not part of this test"));

/** A browser that shows `texts` one after the other, and then keeps the last. Null is while it loads. */
function fakeBrowser(texts: ReadonlyArray<string | null>, errorText?: string) {
  let shown = 0;
  const showNext = () => {
    const text = texts[Math.min(shown, texts.length - 1)];
    shown += 1;
    return text === null
      ? {}
      : { value: { address: "https://a.example/", title: "A", text, isCutOff: false, links: [] } };
  };
  const answer = (method: string): unknown => {
    switch (method) {
      case "Target.createTarget":
        return { targetId: "target" };
      case "Target.attachToTarget":
        return { sessionId: "session" };
      case "Page.navigate":
        return errorText === undefined ? {} : { errorText };
      case "Runtime.evaluate":
        return { result: showNext() };
      default:
        return {};
    }
  };
  const open = vi.fn<RunningVm["open"]>(() =>
    Effect.gen(function* () {
      const pieces = yield* Queue.unbounded<Uint8Array>();
      return {
        write: (text: string) =>
          Effect.gen(function* () {
            const { id, method } = parseQuestion(text.replace("\0", ""));
            const message = Buffer.from(
              `{"method":"Some.event"}\0${JSON.stringify({ id, result: answer(method) })}\0`,
            );
            // A piece can end anywhere, also inside a character.
            const middle = message.length - 30;
            yield* Queue.offerAll(pieces, [message.subarray(0, middle), message.subarray(middle)]);
          }),
        read: Queue.take(pieces),
      };
    }),
  );
  return { open, layer: Vm.layerOf(Effect.succeed({ run, open })) };
}

const read = ({ layer }: Pick<ReturnType<typeof fakeBrowser>, "layer">) =>
  Effect.gen(function* () {
    const reading = yield* Effect.forkChild(
      readPage("https://a.example").pipe(
        Effect.map(({ text }) => text),
        Effect.catchTag("PageUnreadable", ({ message }) => Effect.succeed(`Failed: ${message}`)),
      ),
    );
    while (!reading.pollUnsafe()) {
      yield* TestClock.adjust("500 millis");
    }
    return yield* Fiber.join(reading);
  }).pipe(Effect.provide(layer));

it.effect("waits until the text of a page stops changing", () =>
  Effect.gen(function* () {
    const texts = [null, "", "Loading", "Loading", "Loading", "Out for delivery, €5"];
    expect(yield* read(fakeBrowser(texts))).toBe("Out for delivery, €5");
  }),
);

it.effect("gives what there is of a page that never stops changing", () =>
  Effect.gen(function* () {
    const texts = Array.from({ length: 100 }, (_, second) => `${second} seconds`);
    expect(yield* read(fakeBrowser(texts))).toMatch(/^\d+ seconds$/);
  }),
);

it.effect("fails for a page without text, or one that is not public", () =>
  Effect.gen(function* () {
    const blocked = '{"code":"network_policy_denied","domain":"192.168.0.1"}';
    expect(yield* read(fakeBrowser([""]))).toBe("Failed: The page opened, but shows no text.");
    expect(yield* read(fakeBrowser([blocked]))).toContain(
      "Failed: This address is not on the public",
    );
    expect(yield* read(fakeBrowser(["x"], "net::ERR_NAME_NOT_RESOLVED"))).toBe(
      "Failed: There is no website at this address.",
    );
  }),
);

it.effect("shows the times on a page in the time zone of the user", () =>
  Effect.gen(function* () {
    vi.stubEnv("TZ", "Asia/Tokyo");
    const browser = fakeBrowser(["Delivery at 20:10"]);
    yield* read(browser);
    expect(browser.open).toHaveBeenCalledWith("env", expect.arrayContaining(["TZ=Asia/Tokyo"]));
  }),
);
