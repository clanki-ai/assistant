import { useState } from "react";

/** Tells a refresh that the user asked for from one that happens by itself. */
export function useRefresh(refetch: () => Promise<unknown>) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  return {
    isRefreshing,
    refresh: () => {
      setIsRefreshing(true);
      void refetch().finally(() => setIsRefreshing(false));
    },
  };
}
