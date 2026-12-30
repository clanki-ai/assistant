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

import type { Topic } from "@clanki/contracts/topics";

import { type Changes, getLastChange, isFollowing, mayHaveChanged } from "./changes.ts";
import { type ClientError, Refused, SessionEnded, Unreachable } from "./errors.ts";
import { explain, type Platform } from "./platform.ts";
import { SavedAnswers } from "./saved.ts";
import { Session } from "./session.ts";

export type ClientServices = Platform | Session | Cache;

const KEEP_FOR = "5 minutes";
/** The first failure can be a server that starts again, so nobody hears of it. */
const FIRST_RETRY = "1 second";
const NEXT_RETRIES = "3 seconds";
/** Between two loads for a topic, which a mail sync changes several times a second. */
const REST_MS = 1000;

/** Gets the topics of each request that a query makes. */
export const AskedTopics = Context.Reference<(topics: readonly Topic[]) => void>(
  "@clanki/client/AskedTopics",
  { defaultValue: () => () => undefined },
);

/** Gets the last change that each answer of a query surely has, or 0 when the server does not tell. */
export const NotedChange = Context.Reference<(change: number) => void>(
  "@clanki/client/NotedChange",
  { defaultValue: () => () => undefined },
);

export type QueryState<A> = {
  /** The newest data. Stays when loading it again fails, so show `error` as well. */
  readonly data: A | undefined;
  readonly error: ClientError | null;
  readonly isLoading: boolean;
};

export type QueryOptions<A> = {
  readonly load:
    | Effect.Effect<A, ClientError, ClientServices>
    | ((current: A | undefined) => Effect.Effect<A, ClientError, ClientServices>);
  readonly staleAfter?: Duration.Input;
  readonly refreshOnReturn?: boolean;
  /** Only for what the server cannot announce. */
  readonly refreshEvery?: Duration.Input;
  readonly live?: {
    readonly isNeeded: (data: A) => boolean;
    readonly follow: (
      update: (change: (data: A) => A) => void,
      /** Undefined before the first load. */
      getData: () => A | undefined,
    ) => Effect.Effect<void, ClientError, ClientServices>;
  };
  readonly saved?: {
    /** No other query may have it. */
    readonly name: string;
    readonly schema: Schema.Codec<A, unknown>;
    /** What to keep of data that can grow without end. */
    readonly shorten?: (data: A) => A;
  };
};

type Entry<A> = {
  readonly getState: () => QueryState<A>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly hold: (listener: () => void) => () => void;
  readonly reload: Effect.Effect<A, ClientError>;
  readonly preload: Effect.Effect<A, ClientError, ClientServices>;
  readonly show: (data: A) => void;
  readonly update: (change: (data: A) => A) => void;
  readonly invalidate: () => void;
  readonly forget: () => void;
  readonly resume: () => void;
  /** What its answers depend on, as far as it has asked for them. */
  readonly topics: ReadonlySet<Topic>;
  readonly isWatched: () => boolean;
  /** For a change on the server, which can be one of many in a row. `Infinity` is one without number. */
  readonly refresh: (change: number) => void;
  readonly clear: () => void;
  readonly addChange: (change: (data: A) => A) => void;
  readonly removeChange: (change: (data: A) => A) => void;
};

type AnyEntry = Pick<
  Entry<never>,
  "invalidate" | "forget" | "resume" | "clear" | "topics" | "isWatched" | "refresh"
>;

export type Query<A> = { readonly find: (cache: Cache["Service"]) => Entry<A> };
type AnyQuery = { readonly find: (cache: Cache["Service"]) => AnyEntry };

export const NOTHING: QueryState<never> = { data: undefined, error: null, isLoading: false };

export class Cache extends Context.Service<
  Cache,
  {
    readonly entries: Set<AnyEntry>;
    readonly fork: <A, E extends ClientError>(
      effect: Effect.Effect<A, E, ClientServices>,
    ) => Fiber.Fiber<A, ClientError>;
    readonly now: () => number;
    readonly isActive: Latch.Latch;
    /** Keeps the stream of changes open while a query on screen needs it. */
    readonly followChanges: () => void;
    readonly clear: () => void;
  }
>()("@clanki/client/Cache") {
  static readonly layer = (changesQuery: Query<Changes>) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const fibers = yield* FiberSet.make<unknown, ClientError>();
        const services = yield* Effect.context<Platform | Session>();
        const clock = yield* Clock.Clock;
        const entries = new Set<AnyEntry>();
        const isActive = Latch.makeUnsafe(true);
        let stopFollowing: (() => void) | null = null;
        const cache: Cache["Service"] = {
          entries,
          fork: (effect) => {
            const fiber = Effect.runForkWith(Context.add(services, Cache, cache))(explain(effect));
            FiberSet.addUnsafe(fibers, fiber);
            return fiber;
          },
          now: () => clock.currentTimeMillisUnsafe(),
          isActive,
          followChanges: () => {
            const isNeeded =
              isActive.isOpen() &&
              [...entries].some(({ topics, isWatched }) => topics.size > 0 && isWatched());
            if (isNeeded) {
              stopFollowing ??= changes.subscribe(() => undefined);
            } else {
              stopFollowing?.();
              stopFollowing = null;
            }
          },
          clear: () => {
            for (const entry of entries) {
              entry.clear();
            }
          },
        };

        const changes = changesQuery.find(cache);
        let last = changes.getState();
        // For good, so that it knows what was there before.
        changes.hold(() => {
          const before = last;
          last = changes.getState();
          // The first connection counts: what was loaded before it can have changed since.
          // A connection that never began has hidden nothing, and neither has a session that ended.
          if (
            before.data === undefined ||
            last.data === undefined ||
            (!isFollowing(before) && before.data.connection === last.data.connection)
          ) {
            return;
          }
          const change = getLastChange(before, last);
          for (const { topics, refresh } of entries) {
            if (topics.size > 0 && mayHaveChanged(before, last, [...topics])) {
              refresh(change);
            }
          }
        });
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
  const changes = new Set<(data: A) => A>();
  let error: ClientError | null = null;
  /** Null when it has to be loaded, whatever its age. */
  let loadedAt: number | null = null;
  let startedAt = -Infinity;
  /** The last change that `base` surely has. */
  let loadedChange = 0;
  /** The last change of a topic since the last load started. */
  let toldChange = 0;
  /** Waits while the query is live. */
  const isOutdated = () => toldChange > loadedChange;
  const topics = new Set<Topic>();
  let isForgotten = false;
  let state: QueryState<A> = NOTHING;
  const listeners = new Set<() => void>();
  /** These show the data to somebody. The other listeners only hold it. */
  const watchers = new Set<() => void>();
  let lastSaved: A | undefined;

  let loading: Fiber.Fiber<A, ClientError> | null = null;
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
      const answer = yield* Effect.orDie(
        Schema.encodeEffect(saved.schema)(saved.shorten?.(base) ?? base),
      );
      yield* store.write(savedKey, answer);
    }
  });

  const noteTopics = (asked: readonly Topic[]) => {
    for (const topic of asked) {
      topics.add(topic);
    }
    cache.followChanges();
  };

  const startLoad = () => {
    if (loading) {
      return loading;
    }
    startedAt = now();
    toldChange = 0;
    // The server can have started again since, and with it the numbers.
    loadedChange = 0;
    let answeredChange = Infinity;
    const noteChange = (change: number) => {
      answeredChange = Math.min(answeredChange, change);
    };
    loading = fork(
      Effect.gen(function* () {
        // Or it could end before `loading` is set.
        yield* Effect.yieldNow;
        yield* readSaved;
        const { load } = options;
        const data = yield* explain(Effect.isEffect(load) ? load : load(base)).pipe(
          Effect.provideService(AskedTopics, noteTopics),
          Effect.provideService(NotedChange, noteChange),
        );
        // Keeps the same object when nothing changed, and with it what React made of it.
        base = base !== undefined && Equal.equals(base, data) ? base : data;
        loadedChange = answeredChange;
        loadedAt = isOutdated() ? null : now();
        error = null;
        loading = null;
        publish();
        return data;
      }).pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            loading = null;
            // Or a write would take the old data for good, and end the retries.
            loadedAt = null;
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
    const follow = options.live?.follow(
      (change) => {
        if (base !== undefined) {
          base = change(base);
          loadedAt = now();
          error = null;
          failures = 0;
          publish();
        }
      },
      () => base,
    );

    for (;;) {
      if (!mustLoad && isOutdated() && !isLive()) {
        yield* Effect.sleep(Math.max(0, startedAt + REST_MS - now()));
        yield* isActive.await;
        mustLoad = true;
      }
      if (!mustLoad && !isLive()) {
        if (base === undefined || options.refreshEvery === undefined) {
          return;
        }
        yield* Effect.sleep(options.refreshEvery);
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
        // Trying again gives the same answer.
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
    loadedChange = 0;
    toldChange = 0;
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
      // The stream of changes is a query too, and has none.
      if (topics.size > 0) {
        cache.followChanges();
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
                cache.followChanges();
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
    }).pipe(Effect.tapError((failure) => Effect.sync(() => fail(failure)))),
    preload: Effect.gen(function* () {
      for (;;) {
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
      // Only a load tells the topics, which it needs once it is not live any more.
      if (isLive()) {
        toldChange = Infinity;
      }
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
    topics,
    isWatched: () => watchers.size > 0,
    refresh: (change) => {
      if (change <= loadedChange) {
        return;
      }
      toldChange = Math.max(toldChange, change);
      // It follows its own stream, unless that has failed.
      if (isLive() && error === null) {
        return;
      }
      loadedAt = null;
      // A load that is under way ends first, or a slow one never would.
      if (watchers.size > 0 && loading === null && !isForgotten) {
        restart(false);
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

type Argument = string | number;

export function defineQuery<Args extends readonly Argument[], A>(
  describe: (...args: Args) => QueryOptions<A>,
): (...args: Args) => Query<A> {
  const caches = new WeakMap<Cache["Service"], Map<string, Entry<A>>>();

  return (...args) => {
    const key = JSON.stringify(args);
    return {
      find: (cache) => {
        const entries = caches.get(cache) ?? new Map<string, Entry<A>>();
        caches.set(cache, entries);
        const found = entries.get(key);
        if (found) {
          return found;
        }
        const take = () => {
          entries.set(key, entry);
          cache.entries.add(entry);
        };
        const leave = () => {
          entries.delete(key);
          cache.entries.delete(entry);
        };
        const entry: Entry<A> = makeEntry(cache, key, describe(...args), { take, leave });
        take();
        return entry;
      },
    };
  };
}

export const preload = <A>(query: Query<A>) =>
  Effect.flatMap(Cache, (cache) => query.find(cache).preload);

/** What is loaded already. */
export const peek = <A>(query: Query<A>) =>
  Effect.map(Cache, (cache) => query.find(cache).getState().data);

export const show = <A>(query: Query<A>, data: A) =>
  Effect.map(Cache, (cache) => query.find(cache).show(data));

export const update = <A>(query: Query<A>, change: (data: A) => A) =>
  Effect.map(Cache, (cache) => query.find(cache).update(change));

export const invalidate = (query: AnyQuery) =>
  Effect.map(Cache, (cache) => query.find(cache).invalidate());

export const reload = <A>(query: Query<A>) =>
  Effect.flatMap(Cache, (cache) => query.find(cache).reload);

export const forget = (query: AnyQuery) => Effect.map(Cache, (cache) => query.find(cache).forget());

/** Data that arrives meanwhile gets the change too, so `change` must be fine with having it already. */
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
