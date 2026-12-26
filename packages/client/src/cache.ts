import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberSet from "effect/FiberSet";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { type ClientError, Refused, SessionEnded, Unreachable } from "./errors.ts";
import { explain, type Platform } from "./platform.ts";
import { SavedAnswers } from "./saved.ts";
import { Session } from "./session.ts";

/** Everything that a query or a write can ask for. */
export type ClientServices = Platform | Session | Cache;

/** How long data stays after the last screen that shows it is gone. */
const KEEP_FOR = "5 minutes";
/** The first failure can be a server that starts again, so nobody hears of it. */
const FIRST_RETRY = "1 second";
const NEXT_RETRIES = "3 seconds";

/** What a component gets. Without data and without an error, it is still loading. */
export type QueryState<A> = {
  /** The newest data. Stays when loading it again fails, so show `error` as well. */
  readonly data: A | undefined;
  /** Why the last attempt failed. Null again once one succeeds. */
  readonly error: ClientError | null;
  /** Whether a request is under way, also when there is data already. */
  readonly isLoading: boolean;
};

export type QueryOptions<A> = {
  /** As a function, it gets the data that is there now, to load as much of it again. */
  readonly load:
    | Effect.Effect<A, ClientError, ClientServices>
    | ((current: A | undefined) => Effect.Effect<A, ClientError, ClientServices>);
  /** A screen that opens loads older data again, while it shows it. 30 seconds when left out. */
  readonly staleAfter?: Duration.Input;
  /** False to not load it again because the user came back to the app. */
  readonly refreshOnReturn?: boolean;
  /** Loads it again and again while a screen shows it. Null for as long as that is not needed. */
  readonly refreshEvery?: (data: A) => Duration.Input | null;
  /** Follows changes that the server sends, while a screen shows the data and `isNeeded`. */
  readonly live?: {
    readonly isNeeded: (data: A) => boolean;
    /** Ends when the server ends it. Runs again when that was too early, or the connection broke. */
    readonly follow: (
      update: (change: (data: A) => A) => void,
    ) => Effect.Effect<void, ClientError, ClientServices>;
  };
  /** Keeps the data when the app closes, in an app that can. The next time shows it while it loads. */
  readonly saved?: {
    /** Of all data of this query. No other query may have it. */
    readonly name: string;
    /** Leaves out what an older version of the app saved, when it no longer matches. */
    readonly schema: Schema.Codec<A, unknown>;
  };
};

/** The data of one query in one cache, with everything that keeps it up to date. */
type Entry<A> = {
  readonly getState: () => QueryState<A>;
  readonly subscribe: (listener: () => void) => () => void;
  /** For a screen that nobody can see now. Keeps the data for it, and loads nothing. */
  readonly hold: (listener: () => void) => () => void;
  /** Loads it now, and ends when that has ended. */
  readonly reload: Effect.Effect<A, ClientError>;
  readonly preload: Effect.Effect<A, ClientError, ClientServices>;
  readonly show: (data: A) => void;
  readonly update: (change: (data: A) => A) => void;
  readonly invalidate: () => void;
  readonly forget: () => void;
  readonly resume: () => void;
  readonly clear: () => void;
  readonly addChange: (change: (data: A) => A) => void;
  readonly removeChange: (change: (data: A) => A) => void;
};

/** What the cache does with an entry without knowing its data. */
type AnyEntry = Pick<Entry<never>, "invalidate" | "forget" | "resume" | "clear">;

export type Query<A> = { readonly find: (cache: Cache["Service"]) => Entry<A> };
type AnyQuery = { readonly find: (cache: Cache["Service"]) => AnyEntry };
type AnyFamily = { readonly invalidateAll: (cache: Cache["Service"]) => void };

const NOTHING: QueryState<never> = { data: undefined, error: null, isLoading: false };

export class Cache extends Context.Service<
  Cache,
  {
    readonly entries: Set<AnyEntry>;
    readonly fork: <A, E extends ClientError>(
      effect: Effect.Effect<A, E, ClientServices>,
    ) => Fiber.Fiber<A, ClientError>;
    readonly now: () => number;
    /** Closed while nobody can see the app. */
    readonly isActive: Latch.Latch;
    /** Ends all requests, and forgets everything. */
    readonly clear: () => void;
  }
>()("@clanki/client/Cache") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const fibers = yield* FiberSet.make<unknown, ClientError>();
      const services = yield* Effect.context<Platform | Session>();
      const clock = yield* Clock.Clock;
      const entries = new Set<AnyEntry>();
      const cache: Cache["Service"] = {
        entries,
        fork: (effect) => {
          const fiber = Effect.runForkWith(Context.add(services, Cache, cache))(explain(effect));
          FiberSet.addUnsafe(fibers, fiber);
          return fiber;
        },
        now: () => clock.currentTimeMillisUnsafe(),
        isActive: Latch.makeUnsafe(true),
        clear: () => {
          for (const entry of entries) {
            entry.clear();
          }
        },
      };
      return cache;
    }),
  );
}

function makeEntry<A>(
  cache: Cache["Service"],
  key: string,
  options: QueryOptions<A>,
  place: { readonly take: () => void; readonly leave: () => void },
): Entry<A> {
  const { fork, now, isActive } = cache;
  const staleAfter = Duration.toMillis(options.staleAfter ?? "30 seconds");

  /** As the server has it, so without `changes`. */
  let base: A | undefined;
  /** What writes that are under way will change. */
  const changes = new Set<(data: A) => A>();
  let error: ClientError | null = null;
  /** Null when it has to be loaded, whatever its age. */
  let loadedAt: number | null = null;
  let isForgotten = false;
  let state: QueryState<A> = NOTHING;
  const listeners = new Set<() => void>();
  /** The listeners that show the data to somebody. The others only hold it. */
  const watchers = new Set<() => void>();
  /** What the app has kept of this, so that it does not write the same again. */
  let lastSaved: A | undefined;

  let loading: Fiber.Fiber<A, ClientError> | null = null;
  /** Keeps the data up to date while somebody watches. */
  let watching: Fiber.Fiber<void, ClientError> | null = null;
  let expiring: Fiber.Fiber<void, ClientError> | null = null;

  const publish = () => {
    let data = base;
    if (data !== undefined) {
      for (const change of changes) {
        data = change(data);
      }
    }
    const isLoading = loading !== null;
    if (data !== state.data || error !== state.error || isLoading !== state.isLoading) {
      state = { data, error, isLoading };
      for (const listener of listeners) {
        listener();
      }
    }
  };

  const isLive = () => base !== undefined && options.live?.isNeeded(base) === true;
  /** The changes that a live query follows are newer than any answer. */
  const isStale = () => loadedAt === null || (!isLive() && now() - loadedAt >= staleAfter);

  const fail = (failure: ClientError) => {
    error = failure;
    publish();
  };

  const { saved } = options;
  const savedKey = `${saved?.name} ${key}`;

  const readSaved = Effect.gen(function* () {
    if (saved && base === undefined) {
      const store = yield* SavedAnswers;
      const answer = Schema.decodeUnknownOption(saved.schema)(yield* store.read(savedKey));
      if (Option.isSome(answer)) {
        base = answer.value;
        lastSaved = base;
        publish();
      }
    }
  });

  const save = Effect.gen(function* () {
    if (saved && base !== undefined && base !== lastSaved) {
      const store = yield* SavedAnswers;
      lastSaved = base;
      const answer = yield* Effect.orDie(Schema.encodeEffect(saved.schema)(base));
      yield* store.write(savedKey, answer);
    }
  });

  /** One request at a time, for everyone who waits for it. */
  const startLoad = () => {
    if (loading) {
      return loading;
    }
    loading = fork(
      Effect.gen(function* () {
        // Or it could end before `loading` is set.
        yield* Effect.yieldNow;
        yield* readSaved;
        const { load } = options;
        const data = yield* explain(Effect.isEffect(load) ? load : load(base));
        // Keeps the same object when nothing changed, and with it what React made of it.
        base = base !== undefined && Equal.equals(base, data) ? base : data;
        loadedAt = now();
        error = null;
        loading = null;
        publish();
        return data;
      }).pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            loading = null;
            publish();
          }),
        ),
      ),
    );
    publish();
    return loading;
  };

  const stopLoad = () => {
    loading?.interruptUnsafe();
    loading = null;
  };

  const watch = Effect.fnUntraced(function* (mustLoadFirst: boolean) {
    // React mounts everything twice in development. The first time then ends before its request.
    yield* Effect.yieldNow;
    let mustLoad = mustLoadFirst;
    let failures = 0;
    let wasRefused = false;
    const follow = options.live?.follow((change) => {
      if (base !== undefined) {
        base = change(base);
        loadedAt = now();
        error = null;
        failures = 0;
        publish();
      }
    });

    for (;;) {
      if (!mustLoad && !isLive()) {
        const pause = base === undefined ? null : (options.refreshEvery?.(base) ?? null);
        if (pause === null) {
          return;
        }
        yield* Effect.sleep(pause);
        yield* isActive.await;
        mustLoad = true;
      }

      const failure = yield* (mustLoad || !follow ? Fiber.join(startLoad()) : follow).pipe(
        Effect.match({ onFailure: (reason) => reason, onSuccess: () => null }),
      );
      if (failure === null) {
        yield* save;
      }
      if (failure === null && (mustLoad || !isLive())) {
        mustLoad = false;
        failures = 0;
      } else if (failure === null || failure instanceof Unreachable) {
        failures += 1;
        if (failure !== null && failures > 1) {
          fail(failure);
        }
        yield* Effect.sleep(failures === 1 ? FIRST_RETRY : NEXT_RETRIES);
        yield* isActive.await;
      } else if (!mustLoad && !wasRefused && failure instanceof Refused) {
        // There can be nothing to follow any more, which only the data tells.
        wasRefused = true;
        mustLoad = true;
      } else {
        // Trying again gives the same answer, unless the query loads again and again anyway.
        fail(failure);
        if (isLive()) {
          return;
        }
        mustLoad = false;
      }
    }
  });

  const restart = (mustLoad: boolean) => {
    watching?.interruptUnsafe();
    watching = watchers.size > 0 ? fork(watch(mustLoad)) : null;
  };

  const clear = () => {
    stopLoad();
    watching?.interruptUnsafe();
    watching = null;
    base = undefined;
    lastSaved = undefined;
    changes.clear();
    error = null;
    loadedAt = null;
    publish();
  };

  const remove = () => {
    clear();
    place.leave();
  };

  const expire = () => {
    expiring?.interruptUnsafe();
    expiring = fork(Effect.andThen(Effect.sleep(KEEP_FOR), Effect.sync(remove)));
  };

  // Rendering makes an entry, and can be thrown away.
  expire();

  const listen = (isWatching: boolean) => (listener: () => void) => {
    place.take();
    expiring?.interruptUnsafe();
    expiring = null;
    isForgotten = false;
    listeners.add(listener);
    if (isWatching) {
      const isFirst = watchers.size === 0;
      watchers.add(listener);
      if (isFirst || (isStale() && loading === null)) {
        restart(isStale());
      }
    }
    return () => {
      listeners.delete(listener);
      if (watchers.delete(listener) && watchers.size === 0) {
        restart(false);
        // A screen that opens in its place at once can still use the request.
        fork(
          Effect.andThen(
            Effect.yieldNow,
            Effect.sync(() => {
              if (watchers.size === 0) {
                stopLoad();
                publish();
              }
            }),
          ),
        );
      }
      if (listeners.size > 0) {
        return;
      }
      if (isForgotten) {
        remove();
      } else {
        expire();
      }
    };
  };

  const invalidateNow = () => {
    loadedAt = null;
    stopLoad();
    publish();
    restart(true);
  };

  return {
    getState: () => state,
    subscribe: listen(true),
    hold: listen(false),
    reload: Effect.suspend(() => {
      invalidateNow();
      return Fiber.join(startLoad());
    }).pipe(
      // Whoever asked for it wants to know at once.
      Effect.tapError((failure) => Effect.sync(() => fail(failure))),
    ),
    preload: Effect.gen(function* () {
      for (;;) {
        // Old data will do: the screen that opens loads it again.
        if (base !== undefined) {
          return base;
        }
        const exit = yield* Fiber.await(startLoad());
        if (Exit.isSuccess(exit)) {
          return exit.value;
        }
        const failure = Cause.findErrorOption(exit.cause);
        if (Option.isSome(failure)) {
          return yield* Effect.fail(failure.value);
        }
        // Something newer took its place, unless there is nothing to load any more.
        const session = yield* Session;
        if (session.hasEnded()) {
          return yield* Effect.fail(new SessionEnded());
        }
      }
    }),
    show: (data) => {
      stopLoad();
      base = data;
      loadedAt = now();
      error = null;
      publish();
      restart(false);
    },
    update: (change) => {
      const wasLive = isLive();
      // Also when that load has not started yet, or waits to try again.
      const mustLoad = loading !== null || (watchers.size > 0 && loadedAt === null);
      // Its answer can be from before the change.
      stopLoad();
      if (base !== undefined) {
        base = change(base);
      }
      publish();
      if (mustLoad || !wasLive) {
        restart(mustLoad);
      }
    },
    invalidate: invalidateNow,
    forget: () => {
      if (listeners.size === 0) {
        expiring?.interruptUnsafe();
        remove();
        return;
      }
      isForgotten = true;
      loadedAt = null;
      stopLoad();
      watching?.interruptUnsafe();
      watching = null;
      publish();
    },
    resume: () => {
      const wantsData = error !== null || (options.refreshOnReturn !== false && isStale());
      if (watchers.size > 0 && loading === null && !isForgotten && wantsData) {
        restart(true);
      }
    },
    clear,
    addChange: (change) => {
      changes.add(change);
      publish();
    },
    removeChange: (change) => {
      changes.delete(change);
      publish();
    },
  };
}

/** What tells apart the data of one query, such as an id. */
type Argument = string | number | boolean | null;

type QueryFamily<Args extends readonly Argument[], A> = ((...args: Args) => Query<A>) & AnyFamily;

/**
 * Describes data of the server that screens show. `chatQuery("1")` is then one query, wherever it is
 * used: its data is loaded once, and shared.
 */
export function defineQuery<Args extends readonly Argument[], A>(
  describe: (...args: Args) => QueryOptions<A>,
): QueryFamily<Args, A> {
  // Each query has its own, so that TypeScript knows what is in it.
  const caches = new WeakMap<Cache["Service"], Map<string, Entry<A>>>();
  const entriesOf = (cache: Cache["Service"]) => {
    const entries = caches.get(cache) ?? new Map<string, Entry<A>>();
    caches.set(cache, entries);
    return entries;
  };

  const query = (...args: Args): Query<A> => {
    const key = JSON.stringify(args);
    return {
      find: (cache) => {
        const entries = entriesOf(cache);
        const found = entries.get(key);
        if (found) {
          return found;
        }
        const entry: Entry<A> = makeEntry(cache, key, describe(...args), {
          take: () => {
            entries.set(key, entry);
            cache.entries.add(entry);
          },
          leave: () => {
            entries.delete(key);
            cache.entries.delete(entry);
          },
        });
        entries.set(key, entry);
        cache.entries.add(entry);
        return entry;
      },
    };
  };
  return Object.assign(query, {
    invalidateAll: (cache: Cache["Service"]) => {
      for (const entry of entriesOf(cache).values()) {
        entry.invalidate();
      }
    },
  });
}

/**
 * The data, for a route that waits for it before it opens. Loads it only when there is none yet.
 *
 * @public The routes of the pages that move next use it.
 */
export const preload = <A>(query: Query<A>) =>
  Effect.flatMap(Cache, (cache) => query.find(cache).preload);

// What a write does to the queries that it touches. None of these waits for a request.

/** Puts the newest data in place, such as the answer of a write. Older requests no longer count. */
export const show = <A>(query: Query<A>, data: A) =>
  Effect.map(Cache, (cache) => query.find(cache).show(data));

/** Changes what is there. Does nothing for data that was never loaded. */
export const update = <A>(query: Query<A>, change: (data: A) => A) =>
  Effect.map(Cache, (cache) => query.find(cache).update(change));

/** Loads it again: now when a screen shows it, and otherwise once one does. Takes a family for all. */
export const invalidate = (query: AnyQuery | AnyFamily) =>
  Effect.map(Cache, (cache) => {
    if ("invalidateAll" in query) {
      query.invalidateAll(cache);
    } else {
      query.find(cache).invalidate();
    }
  });

/** Loads it again, and waits for that. For a screen that shows it, when the user asks. */
export const reload = <A>(query: Query<A>) =>
  Effect.flatMap(Cache, (cache) => query.find(cache).reload);

/** For what was deleted. A screen that still shows it keeps it until it is gone, without requests. */
export const forget = (query: AnyQuery) => Effect.map(Cache, (cache) => query.find(cache).forget());

/**
 * Shows a change at once, while `write` saves it. Takes it back when that fails. Data that arrives in
 * the meantime gets the change as well, so `change` must be fine with data that has it already.
 */
export const optimistic = <A, B, E, R>(
  query: Query<A>,
  change: (data: A) => A,
  write: Effect.Effect<B, E, R>,
) =>
  Effect.gen(function* () {
    const entry = query.find(yield* Cache);
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => entry.addChange(change)),
      () => Effect.tap(write, () => Effect.sync(() => entry.update(change))),
      () => Effect.sync(() => entry.removeChange(change)),
    );
  });
