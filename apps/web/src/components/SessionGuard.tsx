import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";

import NeutralScreen from "#/components/NeutralScreen.tsx";
import { fetchSession } from "#/lib/session-client.ts";

/** Leaves the app when its session ends elsewhere, such as in another tab. */
export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { data: session } = useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
    staleTime: 0,
  });
  const hasEnded = session === null;

  useEffect(() => {
    if (hasEnded) {
      // Loads a new page, which also forgets the data of the ended session.
      window.location.replace("/connect");
    }
  }, [hasEnded]);

  return hasEnded ? <NeutralScreen /> : children;
}
