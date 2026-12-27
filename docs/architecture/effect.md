# Effect on the server

Promises are only left at the edges of the server: where it starts and stops, where a request comes in, and in libraries that use them. Follow the example of chat turns (`lib/chats/turns.ts` of `apps/server`) and the route of one automation (`api/routes/automations/$id.ts`).

The documentation of the installed version is in `apps/server/node_modules/effect/AGENTS.md`. Trust that over what you remember, because version 4 renamed a lot.

## Functions and errors

An effect only describes work: without `yield*` it does nothing, and nothing fails either. A function that does something is `Effect.fnUntraced(function* () { … })`. Use `Effect.fn("runJob")` only for steps that are worth finding in a trace, such as a job or a call to a vendor, because it adds a span to each run.

- **An expected error** is a class of its own that extends `AppError`, with a `_tag`, like `ChatNotFound` in `lib/chats/store.ts`. It has the status and the code of the response. Never fail with `AppError` itself: in a union, TypeScript lets it swallow the others.
- **An expected error that its caller has to report** extends `Error`, also with a `_tag`, because `captureUnexpectedError()` ignores an `AppError`. This is for one that never becomes a response, like `StepFailed` in `packages/engine`, or that its caller always turns into something else, like `UnreadableCredentialError` in `packages/db`. An error that is also the response extends `AppError`, and is reported where it happens.
- **An unexpected error**, such as a failed query, is not in the type: it is a defect, from `Effect.promise()` or `Effect.die()`. Routes answer it with a 500 and report it. Use `Effect.catchCause()` where the work must go on.
- **A check that protects something fails**, instead of giving `false`, so that what comes after it cannot run by accident. Make what comes after it from what it returns, as `runAuthenticatedApiEffect()` does. Never put such a check in `Effect.exit()`, `Effect.option()`, `Effect.result()`, a `catch*` function that goes on after the failure, or a fiber of its own: no rule sees it when the outcome is ignored.
- **Give the outcome of a check a type**: `const isValid: boolean = yield* redeemLink(link)`. Without `yield*` it is an effect, which counts as true, and then does not compile.
- **Between two `yield*`, nothing else runs.** So check and change shared state without one in between.
- Take the time from `yield* Clock.currentTimeMillis`, not `Date.now()`, so that a test can move it.

## Services

Make a service of what has state, has to be cleaned up, or must be replaced in tests, and add its layer to `lib/services.ts` of `apps/server`. The rest are functions that ask for services. A service needs no `globalThis`: what its layer acquires is released when the server stops, and when the development server loads new code.

- A function that adds statements to the batch of another one gets `db` as an argument, and is no effect. When it has to look something up first, it is an effect that returns such a function, like `startMatchingAutomations()` in `packages/engine`.
- A value that belongs to the work, and that few functions read, is a `Context.Reference`, like `RowSource` in `packages/ontology`. It has a default, so it is not in the type of every function in between.
- `Layer.mergeAll()` gives none of its services to another. A layer that needs another service gets it with `Layer.provide()`. A layer that is used twice is made once.
- What a package needs from the server is a service that the package declares without a layer, like `MailSettings` in `packages/integrations`. Its layer must not read the configuration while it is built, because tests of other things build every layer.
- **A layer must not begin work**, such as taking jobs: the layers are built before `startRuntime()` cleans up after the previous run, which would mark the new work as failed. Give the service a `start` that `startRuntime()` calls after that, and keep what it starts in a `FiberSet` or `FiberMap` of the layer, like `JobRunner` in `packages/engine`.

## Cancellation and cleanup

Stop work by interrupting its fiber, and wait for that. Interruption skips everything that would come after it, except cleanup such as `Effect.ensuring()`.

- Code that must still save its outcome is `Effect.uninterruptible`, with `Effect.interruptible` around only the wait, as in `readAnswer()` of `lib/chats/turns.ts`.
- Two writes that belong together need one `Effect.uninterruptible()` around both: `query()` protects only one.
- When the caller must get the result too, as for a sign-in that has used its link, give `runEffect()` the option `uninterruptible`.
- An interrupted promise is not waited for: its `signal` is aborted, and the fiber goes on at once. When something else may only start after it has ended, wait for it in the release, as `callSdk()` of the Grok adapter does.

For a connection of a library with promises, follow `mail/connection.ts` of `packages/integrations`:

- Interrupting a promise leaves the connection busy with it. So close the connection, with `Effect.onInterrupt()` on each step.
- An event of the library cannot `yield*`. Let it complete a `Deferred` with `Deferred.doneUnsafe()`, and let a fiber wait for that.
- Its errors can hold what was sent, such as a password. Make an error of your own, without the original as its `cause`.
- A mistake in the library says nothing about the data. Report it at once, and fail with the same typed error as a connection that ended, so that the next connection tries again.

## Work that a vendor does

`session.send()` in `packages/providers` runs a vendor's agent and gives a stream of its events. Use the same shape for other work that somebody follows while it goes on:

- **The work belongs to the scope, not to the stream.** Closing the scope stops the work, and waits until the vendor's process or request is over.
- **What can go wrong before the first event is an error of `send()`**, and what goes wrong later is an error of the stream. So there is no event for an error.
- Callbacks of an SDK put events in a `Queue`. When a callback has to end the work, let it complete a `Deferred`, and run the work with `runUntil()`.

**Never count on an SDK to stop.** Aborting its signal or closing its iterator only asks. Own what it started, and give each step of ending it a time limit: `startProcess()` of the Claude adapter for a process, `callSdk()` of the Grok adapter for a promise. When an SDK starts the process, give it a function that starts it and keeps it. Keep the sum of the limits under 5 seconds, which is what a job gets when the server stops (`lib/stop-limits.ts` of `apps/server`).

An adapter has an error class for each failure that somebody handles, and `ProviderFailed` for the others that we can explain to the user. Everything else is a defect. What the vendor said goes in the `cause`, for the log, and never in the message.

## Timeouts and retries

- A timeout interrupts the work, and waits until that has ended. Pass on the `signal`, or a promise goes on behind its back.
- That includes work that nothing can interrupt, such as a query. When the limit must hold all the same, start the work with `Effect.forkDetach()` and put the timeout on `Fiber.join()`, as `settleInTime()` in the tool gate does. The work then goes on by itself, so do this only when it may end late.
- With `Effect.retry()` after the timeout, each attempt gets the whole time. The other way around, all of them share it.
- `Effect.retry()` tries again after expected errors only. A defect ends it at once.

## Between Effect and promises

**From promises into Effect** there is `runEffect()` in `lib/services.ts` of `apps/server`. Routes do not call it: they use `runAuthenticatedApiEffect()`, or `runDesktopApiEffect()`, which only lets the desktop app in.

**From Effect into promises**, it depends on which rejections you expect:

- none: `Effect.promise()`
- all, because it is a call to something outside of Clanki: `Effect.tryPromise()`, with a `catch` that makes one error of them
- some: `Effect.promise()`, and take the expected ones out of the defects with `Effect.catchDefect()`, as `waitForSdk()` of the Grok adapter does

**A callback that others call** cannot `yield*`. Give it a function that runs effects with the services of the code around it: `Effect.runPromiseWith(yield* Effect.context<Db>())`.

**Effects that a package gets from the server** have no services in their type, because the package cannot know them. Make them in an effect that takes the services and gives them along, as `createAgentTools()` does.

## Tests

Test a function with `it.effect` of `@effect/vitest`, and give it its services:

```ts
it.effect("refuses an automation that is gone", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(deleteAutomation(id, userId));
    expect(error).toMatchObject({ _tag: "AutomationNotFound" });
  }).pipe(Effect.provide(Db.layer)),
);
```

- `Db.layer` uses the database of `setUpTestDatabase()`. Replace a service with `Effect.provideService()`.
- Time stands still. For timeouts and retries, start the work with `Effect.forkChild()` and move the clock with `TestClock.adjust()`.
- The clock does not wait for the database, which answers in real time. So move it in small steps with a query in between, as `passTimeUntil()` in `runner.test.ts` of `packages/engine` does. For something real, such as a process, use `inFastTime()` of `packages/providers`.
- Test routes with `callApi()` and the normal `it`, and end with `await stopServices()` before the database closes.

## Schemas

In `packages/contracts`, use the helpers of `@clanki/contracts/schema`, because some forms of `effect/Schema` accept too much, or do not tell the model what they refuse. The lint rule `clanki/no-raw-schema` says which one to use.

- **`Schema.Struct` leaves out fields that it does not know.** Use `strictStruct()` to refuse them.
- **Use `unionBy()` for objects that differ by one field**, for an error that names the known values.
- **The server encodes its answers with the schema of the endpoint.** So a route answers with a `Date` where the schema is `Schema.DateFromString`, and fields that are not in the schema are not sent.
- **A tool takes its schema through `toToolInput()`.** Add a sample input for a new tool to `lib/ai/tools/server.test.ts` of `apps/server`, which compares what each tool tells the model with what its check accepts.

## Checks

Fix the code instead of turning a rule off. When a rule is wrong about good code, change it for everyone.

`@effect/tsgo` brings its own build of Oxlint, for the exact versions in its README. So upgrade it together with `vite-plus`. Only `pnpm check` uses it: `vp check` and editors do not show its rules.
