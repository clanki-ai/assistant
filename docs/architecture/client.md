# Data in the apps

How the web app and the phone app get data from the server, show it and change it. `packages/client` holds everything of this that does not depend on the app. It is built on [Effect](https://effect.website), and it is part of [#255](https://github.com/clanki-ai/ontology/issues/255). Read [Effect on the server](effect.md) first for functions, errors, schemas and checks, which are the same here.

All pages of both apps use it. The chat pages are a good example: `data/chats.ts` of `packages/client`, with `components/chat/` of `apps/web` and `lib/use-chat.ts` of `apps/mobile`.

## Where code goes

| What                                                              | Where                                |
| ----------------------------------------------------------------- | ------------------------------------ |
| The queries and writes of one area, such as chats                 | `packages/client/src/data/<area>.ts` |
| What both apps make of that data, such as what the assistant does | the same file, in plain functions    |
| What a component does with them: `useQuery()`, `useMutation()`    | the component                        |
| What differs between the apps: address, sign-in, reporting errors | the `Platform` layer of the app      |
| The one client of the app, with its `Platform`                    | `lib/client.ts` of each app          |
| Dates, order and colours: how data looks                          | the app, in functions without Effect |

- **The apps have no code in Effect**, except `lib/client.ts` and what that puts together: in the phone app, `lib/session.ts` and `lib/saved-answers.ts`. A component gets a query or a write from `data/`, and never makes one itself.
- **`packages/client` knows no browser**: no `window`, `document`, cookies or storage. Its TypeScript does not know them either.
- Each endpoint has one query, in one file. Two areas that need the same data import the same query.

## A query

A query describes data of the server. `defineQuery()` takes its arguments, such as an id, and returns how to load it:

```ts
export const automationsQuery = defineQuery(() => ({
  load: request(automationsApi, "GET"),
}));

export const automationRunsQuery = defineQuery((id: number) => ({
  load: request(automationRunsApi, "GET", { params: { id: String(id) } }),
  staleAfter: "15 seconds",
}));
```

`request()` takes the contract of the endpoint, checks the answer against its schema, and infers the types. There is no other way to call the server.

`automationRunsQuery(5)` is the same data wherever it is used. It is loaded once for all components that show it, and stays for 5 minutes after the last one is gone. The options:

| Option            | What it does                                                                             | Without it                         |
| ----------------- | ---------------------------------------------------------------------------------------- | ---------------------------------- |
| `staleAfter`      | A screen that opens shows older data, and loads it again                                 | 30 seconds                         |
| `refreshOnReturn` | `false`: do not load it again when the user comes back to the app. For slow answers only | Loads what is stale                |
| `refreshEvery`    | Gets the data, and returns how long to wait before loading it again, or `null`           | Only loads when something asks for |
| `live`            | Follows [events of the server](#a-live-subscription)                                     | No events                          |
| `saved`           | Keeps the data [when the app closes](#data-that-stays-when-the-app-closes)               | Gone when the app closes           |

`refreshEvery` and `live` only work while a component shows the data. `refreshEvery` also waits while nobody can see the app.

- **Load what the API gives, and work out the rest in the component**: filter, sort and find with plain functions such as `toSorted()`. The React Compiler remembers the result. So one automation is `automations.find(({ id }) => id === automationId)`, and a link between two lists is a `Map`.
- **When one screen needs the data more often**, it gets a query of its own, which keeps the shared one up to date:

  ```ts
  /** For the screen that waits for a phone. */
  export const newDevicesQuery = defineQuery(() => ({
    load: request(devicesApi, "GET").pipe(Effect.tap((devices) => show(devicesQuery(), devices))),
    staleAfter: 0,
    refreshEvery: () => "2 seconds",
  }));
  ```

- **When there is more than one page**, the query has what the user loaded so far, and a write adds the next page: `rowListQuery()` and `loadOlderRows()` in `data/entities.ts`. `load` can be a function, which gets the data that is there now. So loading a list again brings back all of it, and not only the first page.
- **When the server needs longer than usual**, such as for starting a program, add `allowTime("1 minute")` to the request. It only counts in an app that has a time limit.
- **When loading one thing changes another**, invalidate that in `load`, with `Effect.tap(() => invalidate(otherQuery()))`.

## In a component

```tsx
function AutomationList() {
  const { data: automations, error } = useQuery(automationsQuery());

  if (!automations) {
    return error ? (
      <ErrorAlert title="Could not load the automations" error={error} />
    ) : (
      <CollectionStatusCard message="Loading automations…" />
    );
  }
  return (
    <>
      <ErrorAlert title="Could not refresh the automations" error={error} />
      {automations.length === 0 && !error ? <NoAutomations /> : null}
      <Automations automations={automations} />
    </>
  );
}
```

There are five states. Each screen shows all of them, in this order:

| State             | `data`    | `error` | Show                                                               |
| ----------------- | --------- | ------- | ------------------------------------------------------------------ |
| Loading           | undefined | null    | That it is loading                                                 |
| Failed            | undefined | set     | `ErrorAlert` "Could not load the …", in the place of the data      |
| Failed to refresh | there     | set     | `ErrorAlert` "Could not refresh the …" above the data, which stays |
| Empty             | `[]`      | null    | That there is none yet                                             |
| Loaded            | there     | null    | The data                                                           |

- **Never write `data ?? []`.** Data that did not load would look empty.
- An empty list that failed to refresh shows only the error, and not that there is none: there may be some by now.
- `isLoading` is also true while old data is loaded again. Use it for a button that refreshes, not to hide the data.
- Keep the refresh button of a page that has one, and do not add one to other pages. A query that got no answer goes on trying by itself, and the others try again when the user comes back.
- `useQuery(null)` loads nothing, for a query that has to wait for something.
- `reload(query())` loads it again and waits for that. Where the user pulls a list down or presses "Try again", run it with `useMutation()`. Then `isPending` tells about what the user asked for, and not about what happens by itself. It also shows an error at once, and not after the second attempt.

### In the phone app

Use `useScreenQuery()` of `apps/mobile` instead of `useQuery()`. A screen of the phone app stays there below the ones that open from it, and in the background. While nobody can see it, `useScreenQuery()` keeps its data as it is, and loads and follows nothing. When it is back, it loads what is old.

### Errors

Every error is one of five classes of `@clanki/client/errors`, and has a `message` for the user:

| Error          | When                                              | What the query does                                             |
| -------------- | ------------------------------------------------- | --------------------------------------------------------------- |
| `Unreachable`  | No answer, or the connection broke                | Tries again after 1 s, tells the user, and goes on every 3 s    |
| `Refused`      | The server says no. `code` tells why              | Tells the user, and tries again when the user comes back        |
| `Unreadable`   | The answer does not match its schema              | The same                                                        |
| `SessionEnded` | The device has no session any more                | Nothing: all queries stop, and the app goes to the sign-in page |
| `Unexpected`   | A mistake in our own code, which is also reported | Tells the user                                                  |

In a component, tell them apart with `instanceof`: `error instanceof Refused && error.code === "automation_not_found"`. In an effect, use `Effect.catchTag("Refused", …)`. Never handle `SessionEnded`: `SessionGuard` does that for the whole app.

A thing that does not exist is a `Refused`, or missing from the list. Say that it was not found, and not that loading failed.

## A page that loads before it opens

A route waits for its data in its `loader`, and the component is as above:

```ts
export const Route = createFileRoute("/_authenticated/automations/$id/runs")({
  loader: async ({ params }) => {
    const id = parseAutomationId(params.id);
    await Promise.all([
      client.run(preload(automationsQuery())),
      id === null
        ? null
        : client
            .run(preload(automationRunsQuery(id)))
            .catch(ignoreApiError("automation_not_found")),
    ]);
  },
  component: AutomationRunsPage,
});
```

`preload()` only waits when there is no data yet. When it fails, the router shows `ErrorPage`, which says why and can try again. `ignoreApiError()` leaves one error to the page, which then says that the thing does not exist.

Give a page a loader when it should open with its data at once. The chat page has none: it shows itself at once, and then the messages.

## A write

A write is a function that returns an effect. It does the request, and then says which data is no longer right:

```ts
export const deleteAutomation = Effect.fnUntraced(function* (id: number) {
  yield* request(automationApi, "DELETE", { params: { id: String(id) } });
  yield* forget(automationRunsQuery(id));
  yield* update(automationsQuery(), (all) => all.filter((automation) => automation.id !== id));
  yield* invalidate(automationsQuery());
});
```

| What the write knows                         | Use                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| Only that data changed                       | `invalidate(query())`                                                                |
| The new data, because the server answered it | `show(query(), data)`                                                                |
| What changed                                 | `update(query(), change)`, and `invalidate()` after it when the server may know more |
| That something is gone                       | `forget(query(id))` for its own data, and `update()` for the lists that it was in    |

**The write does this, never the component**, because the user can leave before the answer. None of these waits for a new answer. A request that was under way starts again, so an answer from before the write can never replace what came after it.

When the data can have changed even though the write failed, invalidate it either way: `request(…).pipe(Effect.ensuring(invalidate(devicesQuery())))`.

A component runs it with `useMutation()`:

```tsx
const remove = useMutation(deleteAutomation);

<ErrorAlert title="Could not delete the automation" error={remove.error} />
<Button
  disabled={remove.isPending}
  onClick={() => remove.run(id, { onSuccess: () => void navigate({ to: "/automations" }) })}
>
  Delete
</Button>
```

- **Each action has its own `useMutation()`**, with its own `ErrorAlert` next to its button or form. Do not collect them in one state.
- Give more than one value as an object: `run({ id, input })`.
- `onSuccess` and `onError` are for what the component does next, such as closing a dialog. They are not called when it is gone, but the write goes on.
- Running it again clears its error. `reset()` does that without running.
- `cancel()` interrupts it. Use it only for waiting, never for something that changes data: the server may have done that already.
- A write without input is the effect itself: `useMutation(refreshAutomations)`, with `export const refreshAutomations = invalidate(automationsQuery())`. Then `isLoading` and `error` of the query tell how that goes, and not those of the mutation.

### Showing a change before it is saved

`optimistic()` shows the change at once, and takes it back when the write fails:

```ts
export const updateAutomation = ({ id, input }: { id: number; input: UpdateAutomationInput }) =>
  optimistic(
    automationsQuery(),
    (all) =>
      all.map((automation) => (automation.id === id ? { ...automation, ...input } : automation)),
    request(automationApi, "PATCH", { params: { id: String(id) }, body: input }).pipe(
      Effect.tap(() => invalidate(automationsQuery())),
    ),
  );
```

`change` can run more than once, also over data that has the change already. So set a value, and never toggle or add one without looking. Use this for switches and choices. Never use it to delete something: its page would be empty before the server agreed.

## A live subscription

The server can send events, as it does for an answer that is being written. `live` keeps the data of a query up to date with them:

```ts
export const chatQuery = defineQuery((chatId: string) => ({
  load: request(chatApi, "GET", { params: { chatId } }),
  staleAfter: 0,
  live: {
    isNeeded: isRunning,
    follow: (change) =>
      requestEvents(chatEventsApi, { chatId }, chatStreamEventSchema, (event) =>
        change((chat) => applyStreamEvent(chat, event)),
      ).pipe(Effect.andThen(invalidate(chatsQuery()))),
  },
}));
```

- `follow` runs while a component shows the data and `isNeeded` says so. It is interrupted when the last component goes away, or the session ends, and that closes the connection.
- It starts again when the connection breaks, or when it ends while `isNeeded` still holds. So **the first event must hold everything**: after a break, nobody knows what was missed.
- When the server refuses the events, the data is loaded once more, because the answer can be over by then. The error shows only when that does not help.
- `follow` ends normally when the server closes the stream. What has to happen then comes after it, as here.
- The server sends a comment line at least every 20 seconds. After 45 seconds of silence the client takes the connection for lost.
- The component does nothing special: it uses `useQuery(chatQuery(chatId))`.

Data that changes by itself but has no events uses `refreshEvery`.

## The session

The server decides who has a session. The client only notices: a request that is refused with `unauthorized` ends the session of this device, whichever request it was. Then all requests and subscriptions stop, all data is forgotten, and `useSessionEnded()` becomes true. In the web app `SessionGuard` leads to the page that asks for a link. In the phone app the screens of `(connected)` go away.

`data/session.ts` has `checkSession`, `openSession()`, `signOut()`, and `leaveSession` for when the server cannot be told. The web app calls `client.resume()` when it comes back into view, which checks the session and loads what is old. It calls `client.pause()` when nobody can see it. The phone app has `useScreenQuery()` for this, because iOS ends its connections in the background, also the live ones.

What an app has to provide is `Platform`:

- `connection`: which server, and whether a cookie or a token shows the session
- `keep` and `forget`: where the token is, for an app without cookies. `forget` hears whether the user signed out or the server refused, so that the app can explain it
- `timeout`: how long a request may take, for an app whose `fetch` waits forever
- `unreachable`: what to tell the user when the server does not answer
- `reportError`: where mistakes in our own code go

## Tests

Test what an area does in `data/<area>.test.ts` of `packages/client`, and not the pages. `testing/server.ts` takes the place of the server, `open()` that of a component, and `services` gives the rest:

```ts
afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("takes a deleted automation off the list", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/automations", data([automation]));
    server.answer("DELETE /api/automations/5", data({ deleted: true }));
    const automations = yield* open(automationsQuery());
    server.answer("GET /api/automations", data([]));
    yield* deleteAutomation(5);
    yield* settle;
    expect(automations.read()).toMatchObject({ data: [], error: null });
  }).pipe(Effect.provide(services)),
);
```

- Made-up answers must match their schema. Otherwise the query has the error `Unreadable`.
- `yield* settle` lets requests finish. The clock stands still: move it with `TestClock.adjust("3 seconds")`, and `settle` again.
- `server.requests` has the requests so far, `refusal(code, status)` is an error, `lateAnswer()` one that comes when the test says so, and `eventStream()` a live one. Without an answer, the server cannot be reached.
- **What to test for an area**: that each write changes what is on the screen, that an optimistic one is taken back, and how live data follows events. **What not to test again**: loading, retries, polling and the session, which `cache.test.ts` and `request.test.ts` cover for all queries.
- Check the five states of a page in a browser, as AGENTS.md describes.

## Data that stays when the app closes

A query with `saved` shows what it had the last time, while it loads:

```ts
export const chatsQuery = defineQuery(() => ({
  load: request(chatsApi, "GET"),
  saved: { name: "chats", schema: chatsApi.endpoints.GET.data },
}));
```

- Only an app with a `SavedAnswers` layer keeps anything. The phone app has files, in `lib/saved-answers.ts`. The web app has none, so there `saved` does nothing.
- Saved data is always old, so the query loads as well. When that fails, the user sees the error above the saved data, as for every refresh.
- The query saves after it loaded, and after a live subscription ended. What a write changes is saved with the next load.
- Data that does not match the schema is from another version of the app, and is left out. So a change of a schema needs nothing else.
- Everything is deleted when the session ends, whoever ended it.
- Use it for what the user wants to read without a connection, and not for the state of the server, such as the devices.

## Why it is made this way

- **A small cache of our own**, in `cache.ts`. Effect 4 has `effect/reactivity`, which is marked unstable, and `effect/ui/Query`, which is marked experimental. They would add about 12 kB and 39 kB to a page. With the first, the rules above would still be ours to write. With only stable modules, an upgrade of Effect cannot break every page at once. Nothing outside of `cache.ts` and `react.ts` knows how it works, so it can be replaced later.
- **No `Stream`** for the events. It adds about 7 kB, and one callback does the same here.
- **`fetch`, and not `effect/http`**, which is unstable too. Only `request.ts` calls it.

## Checks

All checks of [the server](effect.md#checks) run here too. What is different for the apps:

- **Running effects** is only for `client.ts` of `packages/client`. Elsewhere, give the effect to `useMutation()` or `client.run()`.
- **The rules of hooks** are off for code in Effect, where `use()` of a service looks like a hook, but on in `react.ts` of `packages/client`.
- **`void` in front of an effect** is refused in the apps for what comes from `@clanki/client`. For promises, such as `void navigate()`, it is fine.
- **An event handler that returns an effect** does nothing. TypeScript allows it, and the rule `strict-void-return` does not.
- **`fetch`, `EventSource` and the like** are only for `request.ts`.
