import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { createContext, use, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { type ClientServices, NOTHING, type Query, type QueryState, reload } from "./cache.ts";
import type { Client } from "./client.ts";
import type { ClientError } from "./errors.ts";

export const ClientContext = createContext<Client | null>(null);

export function useClient(): Client {
  const client = use(ClientContext);
  if (!client) {
    throw new Error("Use this inside a ClientContext");
  }
  return client;
}

export function useSessionEnded(): boolean {
  const { session } = useClient();
  return useSyncExternalStore(session.subscribe, session.hasEnded);
}

const doNothing = () => () => undefined;
const noQuery = { getState: () => NOTHING, subscribe: doNothing, hold: doNothing };

export type QueryResult<A> = QueryState<A> & {
  readonly reload: () => void;
  /** Only while `reload` runs. `isLoading` is also true when the query loads by itself. */
  readonly isReloading: boolean;
};

export function useQuery<A>(
  query: Query<A> | null,
  { isPaused = false }: { isPaused?: boolean } = {},
): QueryResult<A> {
  const { cache } = useClient();
  const entry = query?.find(cache) ?? noQuery;
  const state = useSyncExternalStore<QueryState<A>>(
    isPaused ? entry.hold : entry.subscribe,
    entry.getState,
  );
  const reloading = useMutation(reload<A>);
  return {
    ...state,
    reload: () => {
      if (query) {
        reloading.run(query);
      }
    },
    isReloading: reloading.isPending,
  };
}

type MutationState = {
  readonly isPending: boolean;
  readonly isSuccess: boolean;
  readonly error: ClientError | null;
};

/** For what the component does next. Not called once it is gone: the rest belongs in the write. */
type Callbacks<A> = {
  readonly onSuccess?: (result: A) => void;
  readonly onError?: (error: ClientError) => void;
};

export type Mutation<Input, A> = MutationState & {
  readonly run: (input: Input, callbacks?: Callbacks<A>) => void;
  readonly reset: () => void;
  /** Not for a write, which the server may have done already. */
  readonly cancel: () => void;
};

const IDLE: MutationState = { isPending: false, isSuccess: false, error: null };

type Write<Input, A> =
  | Effect.Effect<A, ClientError, ClientServices>
  | ((input: Input) => Effect.Effect<A, ClientError, ClientServices>);

/** The write goes on when the component is gone. */
export function useMutation<A, Input = void>(write: Write<Input, A>): Mutation<Input, A> {
  const client = useClient();
  const [state, setState] = useState(IDLE);
  const current = useRef<{ stop: () => void } | null>(null);
  /** The cleanup of the component itself can still cancel the run. */
  const last = useRef<{ stop: () => void } | null>(null);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- a write can outlive the component
  useEffect(
    () => () => {
      current.current = null;
    },
    [],
  );

  const reset = () => {
    current.current = null;
    setState(IDLE);
  };

  return {
    ...state,
    reset,
    cancel: () => {
      last.current?.stop();
      reset();
    },
    run: (input, { onSuccess, onError } = {}) => {
      const run = { stop: (): void => undefined };
      current.current = run;
      last.current = run;
      setState({ ...IDLE, isPending: true });
      run.stop = client.start(Effect.isEffect(write) ? write : write(input), (exit) => {
        if (current.current !== run) {
          return;
        }
        const error = Exit.isFailure(exit)
          ? Option.getOrNull(Cause.findErrorOption(exit.cause))
          : null;
        setState({ isPending: false, isSuccess: Exit.isSuccess(exit), error });
        if (Exit.isSuccess(exit)) {
          onSuccess?.(exit.value);
        } else if (error) {
          onError?.(error);
        }
      });
    },
  };
}
