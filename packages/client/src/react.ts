import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { createContext, use, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { ClientServices, Query, QueryState } from "./cache.ts";
import type { Client } from "./client.ts";
import type { ClientError } from "./errors.ts";

/** An app puts its client around everything: `<ClientContext value={client}>`. */
export const ClientContext = createContext<Client | null>(null);

function useClient(): Client {
  const client = use(ClientContext);
  if (!client) {
    throw new Error("Use this inside a ClientContext");
  }
  return client;
}

/** Whether to show the way to sign in, instead of the app. */
export function useSessionEnded(): boolean {
  const { session } = useClient();
  return useSyncExternalStore(session.subscribe, session.hasEnded);
}

const nothing: QueryState<never> = { data: undefined, error: null, isLoading: false };
const doNothing = () => () => undefined;
const noQuery = { getState: () => nothing, subscribe: doNothing, hold: doNothing };

/**
 * The data of a query, kept up to date while the component is there. Null loads nothing. While
 * `isPaused`, it keeps the data as it is, for a screen that is there but that nobody can see.
 */
export function useQuery<A>(
  query: Query<A> | null,
  { isPaused = false }: { isPaused?: boolean } = {},
): QueryState<A> {
  const { cache } = useClient();
  const entry = query?.find(cache) ?? noQuery;
  return useSyncExternalStore<QueryState<A>>(
    isPaused ? entry.hold : entry.subscribe,
    entry.getState,
  );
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
  /** Forgets how the last run ended. */
  readonly reset: () => void;
  /** Also ends it when it still runs. Not for a write, which the server may have done already. */
  readonly cancel: () => void;
};

const IDLE: MutationState = { isPending: false, isSuccess: false, error: null };

type Write<Input, A> =
  | Effect.Effect<A, ClientError, ClientServices>
  | ((input: Input) => Effect.Effect<A, ClientError, ClientServices>);

/** Runs a write when the user asks for it. It goes on when the component is gone. */
export function useMutation<A, Input = void>(write: Write<Input, A>): Mutation<Input, A> {
  const client = useClient();
  const [state, setState] = useState(IDLE);
  /** Only the last run tells how it goes, and none once the component is gone. */
  const current = useRef<{ stop: () => void } | null>(null);
  /** Stays when the component goes away, because its own cleanup can still cancel the run. */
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
