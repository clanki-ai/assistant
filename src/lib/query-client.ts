import { QueryClient, type QueryKey } from "@tanstack/react-query";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

export function getQueryClient() {
  if (typeof window === "undefined") {
    return makeQueryClient();
  }

  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}

type PrefetchQueryOptions<TData> = {
  queryKey: QueryKey;
  queryFn: () => Promise<TData>;
  staleTime?: number;
};

/**
 * Warm the query cache for a collection-backed route without blocking navigation.
 *
 * Collection explore routes use `preload: false` and non-blocking loaders so the
 * shell navigates instantly and boneyard skeletons render while collections sync.
 */
export async function prefetchQuery<TData>(options: PrefetchQueryOptions<TData>): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }

  await getQueryClient().ensureQueryData(options);
}
