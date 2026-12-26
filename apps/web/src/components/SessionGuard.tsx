import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

import { NeutralScreen } from "#/components/NeutralScreen.tsx";
import { fetchSession } from "#/lib/session-client.ts";

/** Leaves the app when its session ends elsewhere, such as in another tab. */
export function SessionGuard({ children }: { children: React.ReactNode }) {
  const { data: session } = useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
    staleTime: 0,
  });
  const hasEnded = session === null;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- leaves the page when the session ends
  useEffect(() => {
    if (hasEnded) {
      // Loads a new page, which also forgets the data of the ended session.
      window.location.replace("/connect");
    }
  }, [hasEnded]);

  return hasEnded ? <NeutralScreen /> : children;
}
