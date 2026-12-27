import { useState } from "react";

import { cancelMcpSignIn, waitForMcpSignIn } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import type { McpServerRecord, McpSignInStep } from "@clanki/contracts/integrations/mcp";

/** Keeps waiting when the user opens another page meanwhile, so that the server still appears. */
export function useMcpSignIn(onConnected?: (server: McpServerRecord) => void) {
  const [url, setUrl] = useState<string | null>(null);
  const wait = useMutation(waitForMcpSignIn);
  const cancel = useMutation(cancelMcpSignIn);

  return {
    /** Of the page to sign in on, while Clanki waits for the user. */
    url,
    error: wait.error,
    cancelError: cancel.error,
    reset: wait.reset,
    follow: (step: McpSignInStep) => {
      if (step.type === "connected") {
        onConnected?.(step.server);
        return;
      }
      setUrl(step.url);
      wait.run(undefined, {
        onSuccess: (server) => {
          setUrl(null);
          onConnected?.(server);
        },
        onError: () => setUrl(null),
      });
    },
    cancel: () => {
      wait.cancel();
      setUrl(null);
      cancel.run();
    },
  };
}
