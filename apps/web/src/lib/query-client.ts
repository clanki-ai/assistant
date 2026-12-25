import { QueryClient, type QueryKey } from "@tanstack/react-query";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
    },
  },
});

export function getQueryClient() {
  return queryClient;
}

type PrefetchQueryOptions<TData> = {
  queryKey: QueryKey;
  queryFn: () => Promise<TData>;
  staleTime?: number;
};

/** Warms the query cache before the page that needs it is shown. */
export async function prefetchQuery<TData>(options: PrefetchQueryOptions<TData>): Promise<void> {
  await getQueryClient().ensureQueryData(options);
}
