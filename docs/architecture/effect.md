# Effect on the server

For the web app and the phone app, read this first and then [data in the apps](client.md).

The server is written with [Effect](https://effect.website). Promises are only left [at its edges](#between-effect-and-promises): where it starts and stops, where a request comes in, and in libraries that use them. Chat turns (`lib/chats/turns.ts`) and the route of one automation (`api/routes/automations/$id.ts`) are the examples to follow.

Every package takes `effect` from the catalog in `pnpm-workspace.yaml`, so that there is one version. Its documentation comes with it, in `node_modules/effect/AGENTS.md`. Trust that over what you remember, because version 4 renamed a lot. Prefer what is marked `@stability stable`.

Import the module, not the package: `import * as Effect from "effect/Effect"`. The server is not bundled, and `effect` itself loads every module, which takes about 20 MB and 70 ms more.

## Functions and errors

**An effect only describes work. Without `yield*` it does nothing**, and nothing fails either:

```ts
Effect.gen(function* () {
  findChatRow(chatId, userId); // Wrong: never checks whose chat this is.
  yield* findChatRow(chatId, userId);
});
```

A function that does something is `Effect.fnUntraced(function* () { … })`. Its type says what it needs and which errors to expect:

```ts
class ChatNotFound extends AppError {
  readonly _tag = "ChatNotFound";

  constructor() {
    super("This chat does not exist", "chat_not_found", 404);
  }
}

// (chatId: string, userId: string) => Effect<ChatRow, ChatNotFound, Db>
export const findChatRow = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const rows = yield* query((db) => db.select().from(chats).where(/* … */));
  return rows.at(0) ?? (yield* Effect.fail(new ChatNotFound()));
});
```

- **An expected error** is a class of its own that extends `AppError`, with a `_tag`. It has the status and the code of the response, and `Effect.catchTag()` can tell it from others. Never fail with `AppError` itself: in a union, TypeScript lets it swallow the others. Routes do not accept it.
- **An expected error that its caller has to report** extends `Error`, also with a `_tag`: `captureUnexpectedError()` ignores an `AppError`. Routes do not accept it, so this is for an error that its caller always turns into something else, like `UnreadableCredentialError` in `packages/db`, or that never becomes a response, like `StepFailed` of a background job in `packages/engine`. An error that is also the response extends `AppError`, and is reported where it happens.
- **An unexpected error** is not in the type: it is a defect, from `Effect.promise()` or `Effect.die()`. Routes answer it with a 500 and report it. A failed query is one. Use `Effect.catchCause()` where the work must go on.
- Write `return yield* Effect.fail()`, or `??` as above. Without `return`, TypeScript thinks that the code after it still runs.
- **A check that protects something fails**, instead of giving `false`. What comes after it then cannot run by accident, and `floatingEffect` finds it when nobody runs it. `waitForApproval()` in the tool gate of `packages/providers` does this. Never wrap such a check in `Effect.exit()`, `Effect.option()`, `Effect.result()` or a `catch*` function that goes on after the failure, and never run it in a fiber of its own: no rule sees it when the outcome is ignored. The exception is `add()` and `move()` of the store of the tool gate, which give `false` when another caller was first, because that is a normal answer that `close()` goes on from.
- **Between two `yield*`, nothing else runs.** So check and change shared state without one in between.
- **A check must not be possible to skip.** Give the outcome of one a type, `const isValid: boolean = yield* redeemLink(link)`: without `yield*` it is an effect, which counts as true, and then does not compile. Better still, let the check fail, and make what comes after it from what it returns, as `runAuthenticatedApiEffect()` does. What it returns needs its type for the same reason: `const desktop: Session = isDesktop ? session : yield* Effect.fail(…)`. Never put a check in `Effect.exit()`, `Effect.option()` or `Effect.result()`, or in a fiber that nobody waits for.
- Take the time from `yield* Clock.currentTimeMillis`, not `Date.now()`, so that a test can move it.
- Use `Effect.fn("runJob")` instead of `fnUntraced` for the few steps that are worth finding in a trace, such as a job or a call to a vendor. It adds a span with that name to each run, which is wasted on a small function or a query.

## Services

Make a service of what has state, has to be cleaned up, or must be replaced in tests. The rest are functions that ask for services. A service is a class with a `layer` that makes it:

```ts
export class Turns extends Context.Service<
  Turns,
  { readonly fibers: FiberMap.FiberMap<string>; readonly places: Semaphore.Semaphore }
>()("@clanki/server/chats/Turns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({ fibers: FiberMap.make<string>(), places: Semaphore.make(MAX_TURNS) }),
  );
}
```

Add the layer to `Layer.mergeAll()` in `lib/services.ts` of `apps/server`, which starts all of them with the server. What a layer acquires is released when the server stops, and when the development server loads new code, so a service needs no `globalThis`. Use `const { places } = yield* Turns` to get one.

The database is the service `Db` in `@clanki/db/service`. Run each query or `db.batch()` with `query((db) => …)`. It takes the database that `startRuntime()` opened with `initDatabase()`, before the services start. Only `Db.layer` and tests use `getDb()`.

A function that adds statements to the batch of another one gets `db` as an argument, and is no effect: `closeToolCalls(db, chatId)`. When it has to look something up first, it is an effect that returns such a function. Subscribers of row events do that:

```ts
subscribeToRowEvents("digests", (event) =>
  Effect.map(
    findDigests(event.entity),
    (found) => (db) => found.map(({ id }) => db.insert(digestItems).values({ id })),
  ),
);
```

A value that belongs to the work, and that few functions read, is a `Context.Reference`, not an `AsyncLocalStorage`. It has a default, so it is not in the type of every function in between. `RowSource` says who writes rows:

```ts
insertRows("film", rows).pipe(Effect.provideService(RowSource, { type: "api", userId }));
```

`Layer.mergeAll()` puts services next to each other, and gives none of them to another. Every layer there gets `Db`, from the `Layer.provideMerge(Db.layer)` after it. A layer that needs another service gets it with `Layer.provide()`. Both places then share one `Feeds`, because a layer is made once:

```ts
Layer.mergeAll(Feeds.layer, Digests.layer.pipe(Layer.provide(Feeds.layer)))
  // Also keeps `Db` itself, which `Layer.provide()` would not.
  .pipe(Layer.provideMerge(Db.layer));
```

What a package needs from the server, such as its settings and the error callback, is a service too. The package declares the class without a layer, and the server provides it: `MailSettings` in `packages/integrations`, from `lib/mail.ts`. It must not read the configuration while it is built, because tests of other things build every layer.

### Services that run work

A layer only gets a service ready. It must not begin work, such as taking jobs: the layers are built before `startRuntime()` cleans up after the previous run (`failInterruptedSyncRuns()`, `endInterruptedAnswers()`), which would then mark the new work as failed. Give the service a `start`, and keep what it starts in a `FiberSet` or `FiberMap` of the layer, so that it stops with the services:

```ts
export class Jobs extends Context.Service<Jobs, { readonly start: Effect.Effect<void> }>()(
  "@clanki/engine/Jobs",
) {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const fibers = yield* FiberSet.make();
      const db = yield* Effect.context<Db>();
      const work = Effect.provideContext(takeJobs, db);
      return { start: Effect.asVoid(FiberSet.run(fibers, work)) };
    }),
  );
}
```

`startRuntime()` starts it after the cleanup: `await runEffect(Jobs.use(({ start }) => start))`. `JobRunner` in `packages/engine` works like this.

## Cancellation and cleanup

Stop work by interrupting its fiber, and wait for that: `Fiber.interrupt()`, or `FiberMap.remove()` for work with a key. Clean up with `Effect.acquireUseRelease()`, `Effect.ensuring()` or `Effect.onInterrupt()`. Interruption skips everything else that would come after it. So code that must still save its outcome is `Effect.uninterruptible`, with `Effect.interruptible` around only the wait. `readAnswer()` does this. Two writes that belong together need one `Effect.uninterruptible()` around both: `query()` protects only one. Either way the result is lost, because the interruption follows right after it. When the caller must get that too, as for a sign-in that has used its link, give `runEffect()` the option `uninterruptible`.

### Connections

What has to be closed is acquired with `Effect.acquireRelease()`, and lives as long as the `Effect.scoped()` around its use. `mail/connection.ts` of `packages/integrations` is the example, for a library with promises:

- Its promises cannot be cancelled, so interrupting one leaves the connection busy with it. Close the connection then, with `Effect.onInterrupt()` on each step. A timeout around a step works for the same reason.
- An event of the library cannot `yield*`. Let it open a `Latch` or complete a `Deferred`, with `Latch.openUnsafe()` and `Deferred.doneUnsafe()`, and let a fiber wait for that.
- Its errors can hold what was sent, such as a password. Make an error of your own, without the original as its `cause`.
- A mistake in the library, or an answer that no schema expects, says nothing about the data. Report it at once, and fail with the same typed error as a connection that ended, so that the next connection tries again. As a defect it would look like a mistake of the caller, which keeps the connection.

An interrupted promise is not waited for: its `signal` is aborted, and the fiber goes on at once. When something else may only start after the promise has ended, wait for it in `Effect.callback()`. The effect that its function returns runs after an interruption:

```ts
Effect.callback<Answer, StepFailed>((resume, signal) => {
  const asking = generate({ prompt, signal }).then(
    (answer) => resume(Effect.succeed(answer)),
    (cause: unknown) => resume(Effect.fail(new StepFailed("No answer", { cause }))),
  );
  return Effect.promise(() => asking);
});
```

## Streams, and work that a vendor does

`session.send()` in `packages/providers` runs a vendor's agent and gives a stream of its events. Use the same shape for other work that somebody follows while it goes on:

```ts
// (message) => Effect<Stream<SessionEvent, AiError>, SessionBusy, Scope>
const answer = Effect.gen(function* () {
  const events = yield* session.send({ text });
  yield* Stream.runForEach(events, saveEvent);
}).pipe(Effect.scoped);
```

- **The work belongs to the scope, not to the stream.** `send()` is an `Effect.acquireRelease()`. When the scope closes, for any reason, the work stops, and closing waits until the vendor's process or request is over. A reader that stops early or is interrupted leaves nothing behind.
- **What can go wrong before the first event is an error of `send()`**, and what goes wrong later is an error of the stream. So there is no event for an error.
- Callbacks of an SDK put events in a `Queue`, with `Queue.offerUnsafe()`, and `Stream.fromQueue()` reads it. `Queue.endUnsafe()` and `Queue.failCauseUnsafe()` end it after the events that are already in it.
- **When a callback has to end the work**, let it complete a `Deferred`, and run the work with `runUntil(ended, work)` in `packages/providers`. It interrupts the work, waits for its cleanup, and answers with what the callback gave.

**Never count on an SDK to stop.** Aborting its signal or closing its iterator only asks. Own what it started, and give each step of ending it a time limit:

- A process is acquired with `startProcess()` of the Claude adapter. Its release asks the process to end, kills it after 2 seconds, and waits until it is gone. When an SDK starts the process, as Anthropic's does, give it a function that starts it and keeps it.
- For a promise in this process, abort its signal in the release and wait for the promise, with a limit. See `callSdk()` of the Grok adapter. Acquire the promise, not its result, when it can hang: `acquire` cannot be interrupted.
- `Stream.fromAsyncIterable()` calls `return()` of the iterator when the stream ends early, before the release starts. That of Anthropic's SDK waits up to 2 seconds for its process, in real time, so the Claude adapter gives the stream an iterator without it.
- Keep the sum of the limits under 5 seconds. A job that is interrupted because the server stops gets that long to end, see `lib/stop-limits.ts` of `apps/server`.
- A timeout does work in a release, although that cannot be interrupted itself.

**Which errors an adapter has:** a class for each one that somebody handles, such as `SignInRequired`, and one, `ProviderFailed`, for failures that we can explain to the user, such as a usage limit. Everything else is a defect. What the vendor said goes in the `cause`, for the log, and never in the message. An `AppError` is not reported by itself, so the caller reports the ones that need a look, such as `ContainmentBroken`, with `captureError()`.

## Timeouts and retries

```ts
export const loadFeed = (url: string) =>
  Effect.tryPromise({
    try: (signal) => downloadFeed(url, signal),
    catch: (cause) => new FeedUnavailable({ cause }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: "10 seconds",
      orElse: () => Effect.fail(new FeedUnavailable()),
    }),
    Effect.retry({ schedule: Schedule.exponential("1 second"), times: 3 }),
  );
```

- A timeout interrupts the work, and waits until that has ended. Pass on the `signal`, or a promise goes on behind its back.
- That includes work that nothing can interrupt, such as a query. When the limit must hold all the same, start the work with `Effect.forkDetach()` and put the timeout on `Fiber.join()`. The work then goes on by itself, so do this only when it may end late. `settleInTime()` in the tool gate does this.
- The order matters: here each attempt has 10 seconds. With the timeout last, all of them share it.
- `Effect.retry()` tries again after expected errors only. A defect, such as a rejection in `Effect.promise()`, ends it at once.

## Between Effect and promises

**From promises into Effect** there is `runEffect()` in `lib/services.ts` of `apps/server`. It rejects with the error itself. Only these use it: the start and the stop of the server, the checks before a route, the wrappers of routes, and the callbacks of the stream in `api/routes/chats/$chatId/events.ts`.

A route uses `runAuthenticatedApiEffect()`, which checks the session first, or `runDesktopApiEffect()`, which only lets the desktop app in. Both take a function, written in place, whose typed errors are of `AppError`. They give it the id of the user, and the session for the few that need more of it. `readBody()` and `readQuery()` check what the client sent against the contract, and fail with the answer when it does not match:

```ts
PATCH: async ({ request, params, readBody }) =>
  runAuthenticatedApiEffect(request, (userId) =>
    Effect.gen(function* () {
      const id = yield* requirePositiveIntParam(params.id, "automation id");
      const body = yield* readBody();
      return apiSuccess(yield* updateAutomation(id, userId, body));
    }),
  ),
```

**From Effect into promises**, it depends on which rejections you expect:

- none: `Effect.promise()`
- all, because it is a call to something outside of Clanki: `Effect.tryPromise()`, with a `catch` that makes one error of them
- some: `Effect.promise()`, and take the expected ones out of the defects with `Effect.catchDefect()`, as `waitForSdk()` of the Grok adapter does with a refused sign-in

**A callback that others call**, such as a handler that an SDK takes, cannot `yield*`. Give it a function that runs effects with the services of the code around it: `Effect.runPromiseWith(yield* Effect.context<Db>())`.

**Effects that a package gets from the server**, such as the tools and the store of the tool gate, have no services in their type, because the package cannot know them. Make them in an effect that takes the services and gives them along: `createAgentTools()` and `chatToolCallStore` do so with `yield* Db`.

## Tests

Test a function with `it.effect` of `@effect/vitest`, and give it its services. `Db.layer` uses the database of `openTestDatabase()`. To replace a service, use `Effect.provideService(AiProviders, { … })`. A test of code with promises runs an effect that only needs the database with `runWithDb()` of `@clanki/db/testing`.

```ts
import { expect, it } from "@effect/vitest";

it.effect("refuses an automation that is gone", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(deleteAutomation(id, userId));
    expect(error).toMatchObject({ _tag: "AutomationNotFound" });
  }).pipe(Effect.provide(Db.layer)),
);
```

Time stands still in `it.effect`, so timeouts and retries need no waiting. Start the work, and move the clock:

```ts
it.effect("tries again when the feed does not answer", () =>
  Effect.gen(function* () {
    const loading = yield* Effect.forkChild(loadFeed(url));
    yield* TestClock.adjust("1 minute");
    expect(yield* Fiber.join(loading)).toBe(feed);
  }),
);
```

The clock does not wait for the database, which answers in real time. So move it in small steps with a query in between, until the rows are as expected, as `passTimeUntil()` in `runner.test.ts` of `packages/engine` does.

Something real, such as a process, needs real time to end, while its limits wait for the clock of the test. `inFastTime()` in the tests of `packages/providers` moves that clock along until the effect is over.

Import the rest, such as `vi` and `beforeEach`, from `vite-plus/test`: both use the same Vitest. Packages take `@effect/vitest` from the catalog, in the version of `effect`.

Test routes as before, with `callApi()` and the normal `it`, and end with `await stopServices()` before the database closes.

## Schemas

The server, the apps and `packages/contracts` use `effect/Schema`. Some packages, such as `packages/providers`, still have schemas of their own in Zod.

The schemas in `packages/contracts` check what comes from outside, and describe the tools of the assistant to the model. Some forms of `effect/Schema` accept too much, or do not tell the model what they refuse. The helpers in `@clanki/contracts/schema` replace them, and the lint rule `clanki/no-raw-schema` asks for them there:

| Instead of                                                        | Use                                                      | Why                                            |
| ----------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------- |
| `Schema.Number`, `Schema.NumberFromString`                        | `Schema.Finite`, `Schema.Int`, `Schema.FiniteFromString` | Accepts `NaN` and infinity                     |
| `Schema.Record`, `Schema.StructWithRest`                          | `recordOf()`, `recordWith()`                             | Keeps `__proto__`                              |
| `Schema.optional()`                                               | `Schema.optionalKey()`                                   | Tells the model that the field may be `null`   |
| `Schema.withDecodingDefault()`, `Schema.withDecodingDefaultKey()` | `withDefault()`                                          | Does not tell the model the default            |
| `Schema.Trim`                                                     | `trimmed()`                                              | Does not tell the model the limits that follow |

- **`Schema.Struct` leaves out fields that it does not know.** Use `strictStruct()` to refuse them. It has no `fields`, because a struct made of those would not be strict.
- **Use `unionBy()` for objects that differ by one field**, for an error that names the known values.
- **A field is left out, never `undefined`.** The compiler option `exactOptionalPropertyTypes` checks this, because JSON has no `undefined`.
- **The server encodes its answers with the schema of the endpoint.** So a route answers with a `Date` where the schema is `Schema.DateFromString`, and the client gets a `Date` too. Fields that are not in the schema are not sent.
- **A tool takes its schema through `toToolInput()`.** For one without input that is `jsonRecordSchema`, because an empty `Schema.Struct` also takes a text or a list. A test in `lib/ai/tools/server.test.ts` of `apps/server` compares what each tool tells the model with what its check accepts. Add a sample input there for a new tool.

## Checks

`pnpm check` catches the mistakes that compile but do not work as they look. Fix the code instead of turning a rule off; when a rule is wrong about good code, change it for everyone.

- **The rules of Effect itself**, from `@effect/tsgo`, in `effect.oxlintrc.json`: its correctness and anti-pattern rules. They know the types, so they find an effect that nobody runs, `yield` without `*`, a missing `return` before `yield* Effect.fail()`, `try` and timers inside an effect, errors of type `unknown` or `Error`, a layer that is provided outside of `lib/services.ts`, and unstable APIs. Tests may use unstable ones, because `@effect/vitest` is.
- **Running effects** (`Effect.runPromise()` and the like) is only for `lib/services.ts`, tests, and the test helpers and scripts of packages, so that everything uses the same services and stops with the server. `pnpm clanki link` does it too, because it is a process of its own. The apps have [one place of their own](client.md#checks).
- **Four rules of our own**, in `packages/oxlint-plugin`: no `throw` in a generator, no `getDb()` in an effect, no `void` in front of what can be an effect, which hides from the other rules that nobody runs it, and no `Effect.ignore` or `Effect.catch(() => …)` that drops an error without a look at it.
- **Sessions**: every handler of a route is one call of a wrapper that checks the session, with nothing around it and its work as a function in place. An argument such as `after(runEffect(deleteLink(id)))` would begin before the check.
- **Importing `effect`** as a whole.

`@effect/tsgo` brings its own build of Oxlint, for the exact versions in its README. So upgrade it together with `vite-plus`. It changes nothing in `node_modules`. Only this check uses it: `vp check` and editors use the normal one and do not show these rules.
