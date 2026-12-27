import { useEffect } from "react";

import { useSessionEnded } from "@clanki/client/react";
import { NeutralScreen } from "#/components/NeutralScreen.tsx";
import { client } from "#/lib/client.ts";

export function SessionGuard({ children }: { children: React.ReactNode }) {
  const hasEnded = useSessionEnded();

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- leaves the page when the session ends
  useEffect(() => {
    if (hasEnded) {
      // Loads a new page, which also forgets the data of the ended session.
      window.location.replace("/connect");
    }
  }, [hasEnded]);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- tells the client when the user is back
  useEffect(() => {
    const follow = () =>
      document.visibilityState === "visible" ? client.resume() : client.pause();
    // A tab can start in the background, and nothing tells that later.
    if (document.visibilityState !== "visible") {
      client.pause();
    }
    document.addEventListener("visibilitychange", follow);
    window.addEventListener("online", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      window.removeEventListener("online", follow);
    };
  }, []);

  return hasEnded ? <NeutralScreen /> : children;
}
