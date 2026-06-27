/**
 * Collection explore routes should navigate instantly and show boneyard
 * skeletons while client-side collections fetch. Do not await prefetch in
 * loaders — that blocks the route transition until data is ready.
 */
export function kickoffCollectionPrefetch(...prefetchers: ReadonlyArray<() => Promise<unknown>>) {
  for (const prefetch of prefetchers) {
    void prefetch();
  }
}

export const collectionExploreRoute = {
  ssr: false,
  preload: false,
} as const;
