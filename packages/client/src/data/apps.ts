import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Latch from "effect/Latch";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { appApi, appsApi } from "@clanki/contracts/api/endpoints";
import { appQuerySchema } from "@clanki/contracts/apps/query";
import { describeIssues, parseOrNull } from "@clanki/contracts/parse";
import { type Topic, topics } from "@clanki/contracts/topics";

import { composeAppPage } from "../apps/page.ts";
import { Cache, type ClientServices, defineQuery } from "../cache.ts";
import { isFollowing, mayHaveChanged } from "../changes.ts";
import { type ClientError, Refused, Unreachable } from "../errors.ts";
import { explain } from "../platform.ts";
import { request } from "../request.ts";
import { runAppQuery } from "./app-query.ts";
import { changesQuery } from "./changes.ts";

/** The owner can change the files of an app too, which nothing tells. */
const staleAfter = 0;

export const appsQuery = defineQuery(() => ({ load: request(appsApi, "GET"), staleAfter }));

export const appQuery = defineQuery((slug: string) => ({
  load: request(appApi, "GET", { params: { slug } }),
  staleAfter,
}));

const messageSchema = Schema.fromJsonString(
  Schema.Union([
    /** From the frame of the web app, which has no page yet. */
    Schema.Struct({ type: Schema.Literal("ready") }),
    /** From each page before its other messages, also when it loads again. */
    Schema.Struct({ type: Schema.Literal("start") }),
    Schema.Struct({
      type: Schema.Literal("call"),
      id: Schema.String,
      method: Schema.String,
      params: Schema.optionalKey(Schema.Unknown),
    }),
    /** Ends a call that gives more than one answer. */
    Schema.Struct({ type: Schema.Literal("stop"), id: Schema.String }),
  ]),
);

/** The server runs two at once for everybody, and lets others wait for a few seconds. */
const MAX_QUERIES = 2;
/** Between two runs of a live query, however often the rows change. */
const REST = "1 second";
/** Before a query that failed for a cause that passes runs again, also without a change. */
const RETRY = "3 seconds";

type Answer = Effect.Success<ReturnType<typeof runAppQuery>>;
type Ask = Effect.Effect<Answer, ClientError, ClientServices>;
type Outcome = { type: "result"; value: unknown } | { type: "error"; message: string };
type Tell = (outcome: Outcome) => void;

const fail = (message: string): Outcome => ({ type: "error", message });

const toOutcome = Result.match({
  onFailure: ({ message }: ClientError) => fail(message),
  onSuccess: ({ rows }: Answer): Outcome => ({ type: "result", value: rows }),
});

const runOnce = (ask: Ask, tell: Tell) =>
  Effect.map(Effect.result(ask), (answer) => tell(toOutcome(answer)));

const canPass = (error: ClientError) =>
  error instanceof Unreachable || (error instanceof Refused && error.code === "too_many_queries");

/** Starts something while the page can be seen, and ends it with the function that `start` gives. */
type WhileVisible = (start: () => () => void) => () => void;

const keepRunning = Effect.fnUntraced(function* (ask: Ask, tell: Tell, whileVisible: WhileVisible) {
  const changes = changesQuery().find(yield* Cache);
  type Changes = ReturnType<typeof changes.getState>;
  const news = yield* Latch.make();
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      changes.hold(() => {
        news.openUnsafe();
      }),
    ),
    (leave) => Effect.sync(leave),
  );
  // Only this keeps the connection open. Without it there is no news, and a new one is news.
  yield* Effect.acquireRelease(
    Effect.sync(() => whileVisible(() => changes.subscribe(() => undefined))),
    (leave) => Effect.sync(leave),
  );
  const waitUntil = Effect.fnUntraced(function* (isTrue: (state: Changes) => boolean) {
    while (!isTrue(changes.getState())) {
      news.closeUnsafe();
      yield* news.await;
    }
  });

  // Or a change between the answer and the connection would be missed.
  yield* waitUntil(isFollowing);
  let read: readonly Topic[] | undefined;
  for (;;) {
    const before = changes.getState();
    const answer = yield* Effect.result(ask);
    if (Result.isSuccess(answer)) {
      read = answer.success.entities.map((entity) => topics.rows(entity));
    }
    tell(toOutcome(answer));
    const topicsRead = read;
    yield* Effect.sleep(REST);
    const change = waitUntil((now) => mayHaveChanged(before, now, topicsRead));
    yield* Result.isFailure(answer) && canPass(answer.failure)
      ? Effect.timeoutOption(change, RETRY)
      : change;
  }
}, Effect.scoped);

/** All that an app can reach. Each one is also a function of the binding library in its page. */
const methods = new Map<
  string,
  (ask: Ask, tell: Tell, whileVisible: WhileVisible) => Effect.Effect<void, never, ClientServices>
>([
  ["sql", runOnce],
  ["live", keepRunning],
]);

/**
 * Answers the page of an app, which can send whatever it likes. Goes on until it is interrupted, and
 * nothing of the page then keeps running.
 */
export const serveApp = Effect.fnUntraced(function* ({
  slug,
  source,
  listen,
  send,
  whileVisible = (start) => start(),
}: {
  /** Which app the page is of, so that the server gives it only the tables of that app. The page cannot say it. */
  slug: string;
  source: string;
  /** Passes on each message of the page, until the function that it gives is called. */
  listen: (receive: (message: unknown) => void) => () => void;
  send: (message: string) => void;
  /** The queries of a page that nobody sees wait until somebody does. */
  whileVisible?: WhileVisible;
}) {
  const inbox = yield* Queue.unbounded<unknown>();
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      listen((message) => {
        Queue.offerUnsafe(inbox, message);
      }),
    ),
    (leave) => Effect.sync(leave),
  );
  const isVisible = yield* Latch.make();
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      whileVisible(() => {
        isVisible.openUnsafe();
        return () => {
          isVisible.closeUnsafe();
        };
      }),
    ),
    (leave) => Effect.sync(leave),
  );
  const calls = yield* FiberMap.make<string>();
  const oneOfFew = Semaphore.withPermit(yield* Semaphore.make(MAX_QUERIES));

  const answerCall = (id: string, method: string, params: unknown) => {
    let last = "";
    const tell = (outcome: Outcome) => {
      const answer = JSON.stringify({ ...outcome, id });
      // The page would only draw the same again.
      if (answer !== last) {
        last = answer;
        send(answer);
      }
    };
    const run = methods.get(method);
    const query = Schema.decodeUnknownResult(appQuerySchema)(params);
    if (!run) {
      return Effect.sync(() => tell(fail(`Clanki has no "${method}" for apps`)));
    }
    if (Result.isFailure(query)) {
      const { issue } = query.failure;
      return Effect.sync(() => tell(fail(describeIssues(issue))));
    }
    // Last, and `query` has nothing of the page but the SQL and its values.
    const asked = { ...query.success, app: slug };
    const ask = Effect.andThen(isVisible.await, explain(oneOfFew(runAppQuery(asked))));
    return run(ask, tell, whileVisible);
  };

  for (;;) {
    const message = parseOrNull(messageSchema, yield* Queue.take(inbox));
    switch (message?.type) {
      case "ready":
        send(JSON.stringify({ type: "document", html: composeAppPage(source) }));
        break;
      case "start":
        yield* FiberMap.clear(calls);
        break;
      case "call":
        yield* FiberMap.run(
          calls,
          message.id,
          answerCall(message.id, message.method, message.params),
        );
        break;
      case "stop":
        yield* FiberMap.remove(calls, message.id);
        break;
      default:
    }
  }
}, Effect.scoped);
