import { useState } from "react";

import {
  addMcpServer,
  cancelMcpSignIn,
  signInToMcpServer,
  waitForMcpSignIn,
} from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import type {
  AddMcpServer,
  McpServerRecord,
  McpSignInStep,
} from "@clanki/contracts/integrations/mcp";

/** Keeps waiting when the user opens another page meanwhile, so that the server still appears. */
function useMcpSignIn(onConnected?: (server: McpServerRecord) => void) {
  const [url, setUrl] = useState<string | null>(null);
  const wait = useMutation(waitForMcpSignIn);
  const cancel = useMutation(cancelMcpSignIn);

  return {
    /** Of the page to sign in on, while Clanki waits for the user. */
    url,
    error: wait.error,
    cancelError: cancel.error,
    reset: () => {
      wait.reset();
      setUrl(null);
    },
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

export function useMcpSignInAgain(id: string) {
  const start = useMutation(signInToMcpServer);
  const signIn = useMcpSignIn();
  return {
    url: signIn.url,
    isStarting: start.isPending,
    error: start.error ?? signIn.error,
    cancelError: signIn.cancelError,
    cancel: signIn.cancel,
    start: () => {
      signIn.reset();
      start.run(id, { onSuccess: signIn.follow });
    },
  };
}

export type McpConnect = ReturnType<typeof useMcpConnect>;

export function useMcpConnect(onConnected: (server: McpServerRecord) => void) {
  const add = useMutation(addMcpServer);
  const signIn = useMcpSignIn(onConnected);

  /** The sign-in itself goes on, and the server still appears. */
  const reset = () => {
    add.reset();
    signIn.reset();
  };
  return {
    url: signIn.url,
    isStarting: add.isPending,
    error: add.error ?? signIn.error,
    cancelError: signIn.cancelError,
    cancel: signIn.cancel,
    reset,
    start: (server: AddMcpServer) => {
      reset();
      add.run(server, { onSuccess: signIn.follow });
    },
  };
}
