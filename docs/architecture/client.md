# Data in the apps

How the web app and the phone app get data from the server, show it and change it, with `packages/client`. Read [Effect on the server](effect.md) first for functions, errors, schemas and checks, which are the same here.

Follow the example of the chat pages: `data/chats.ts` of `packages/client`, with `components/chat/` of `apps/web` and `lib/use-chat.ts` of `apps/mobile`.

- The queries and writes of one area are in `packages/client/src/data/<area>.ts`, with plain functions for what both apps make of that data. How data looks, such as dates, order and colours, belongs to the app.
- The apps have no code in Effect besides schemas, except what makes the client in `lib/client.ts`. A component gets a query or a write from `data/`, and never makes one itself.
- Each endpoint has one query, in one file. Two areas that need the same data import the same query.

## A query

`defineQuery()` describes data of the server, and `request()` is the only way to call it. The options are explained at `QueryOptions` in `cache.ts`.

- **Load what the API gives, and work out the rest in the component**, with plain functions such as `toSorted()`. The React Compiler remembers the result.
- **When one screen needs the data more often**, it gets a query of its own, which keeps the shared one up to date, like `newDevicesQuery()`.
- **When there is more than one page**, the query has what the user loaded so far, and a write adds the next page: `rowListQuery()` and `loadOlderRows()`.
- **When the server needs longer than usual**, such as for starting a program, add `allowTime("1 minute")` to the request.
- **When loading one thing changes another**, invalidate that in `load`, with `Effect.tap(() => invalidate(otherQuery()))`.
- **Data that changes by itself** uses `live` when the server sends events, and `refreshEvery` otherwise. The first event must hold everything: after a break, nobody knows what was missed.
- **Use `saved` for what the user wants to read without a connection**, and not for the state of the server, such as the devices. Only the phone app keeps it. Everything saved is deleted when the session ends, whoever ended it.

## In a component

Each screen shows all five states of `useQuery()`, as `routes/_authenticated/automations/index.tsx` of `apps/web` does:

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
- Do not add a refresh button to a page that has none. Queries try again by themselves, or when the user comes back.
- Where the user pulls a list down or presses "Try again", run `reload(query())` with `useMutation()`. Then `isPending` tells about what the user asked for, and not about what happens by itself.
- In the phone app, use `useScreenQuery()` instead of `useQuery()`, because a screen stays there below the ones that open from it, and in the background.
- Tell errors apart with `instanceof`: `error instanceof Refused && error.code === "automation_not_found"`. Say of a thing that does not exist that it was not found, and not that loading failed. Never handle `SessionEnded`: `SessionGuard` does that for the whole app.
- Give a page a loader with `preload()` when it should open with its data at once, like `routes/_authenticated/automations/$id/runs.tsx`. `ignoreApiError()` leaves one error to the page.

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

- **The write does this, never the component**, because the user can leave before the answer. `onSuccess` and `onError` of `run()` are for what the component does next, such as closing a dialog.
- Use `show()` when the server answered with the new data, and `invalidate()` after `update()` when the server may know more.
- When the data can have changed even though the write failed, invalidate it either way, with `Effect.ensuring()`, like `removeDevice()`.
- **Each action has its own `useMutation()`**, with its own `ErrorAlert` next to its button or form.
- Use `cancel()` only for waiting, never for something that changes data: the server may have done that already.
- `optimistic()` shows a change before it is saved, like `updateAutomation()`. The change can run more than once, so set a value, and never toggle or add one without looking. Use it for switches and choices, and never to delete something: its page would be empty before the server agreed.

## Tests

Test what an area does in `data/<area>.test.ts` of `packages/client`, and not the pages, with `testing/server.ts` in the place of the server. `automations.test.ts` is an example.

- Test that each write changes what is on the screen, that an optimistic one is taken back, and how live data follows events. Do not test loading, retries, polling and the session again: `cache.test.ts` and `request.test.ts` cover them for all queries.
- Made-up answers must match their schema. Otherwise the query has the error `Unreadable`.
- `yield* settle` lets requests finish. The clock stands still: move it with `TestClock.adjust("3 seconds")`, and `settle` again.
- Check the five states of a page in a browser, as AGENTS.md describes.

## Why it is made this way

- **A small cache of our own**, in `cache.ts`. Effect 4 has `effect/reactivity`, which is marked unstable, and `effect/ui/Query`, which is marked experimental. They would add about 12 kB and 39 kB to a page, and with the first, the rules above would still be ours to write. With only stable modules, an upgrade of Effect cannot break every page at once.
- **No `Stream`** for the events. It adds about 7 kB, and one callback does the same here.
- **`fetch`, and not `effect/http`**, which is unstable too.
