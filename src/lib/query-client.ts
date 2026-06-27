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
 * Warm the query cache for a collection-backed route.
 *
 * The data routes render inside `ClientOnly`, so the server never paints the
 * real UI — it only renders the loading fallback. Fetching during SSR would
 * also fail because the REST helpers use relative URLs, so prefetching is a
 * client-only optimization that primes the cache before client navigation.
 */
export async function prefetchQuery<TData>(options: PrefetchQueryOptions<TData>): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }

  await getQueryClient().ensureQueryData(options);
}
