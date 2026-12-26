import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { forgetSession, readSession, type Session } from "#/lib/session.ts";
import { SessionContext, type SessionState } from "#/lib/use-session.ts";

function readFirstState(): SessionState {
  try {
    return { session: readSession(), notice: null };
  } catch (error) {
    const reason = error instanceof Error ? error : "The keychain of this phone did not open.";
    return {
      session: null,
      notice: { title: "Could not read the saved connection", error: reason },
    };
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState(readFirstState);

  const open = (session: Session) => setState({ session, notice: null });
  const leave = async (notice: SessionState["notice"] = null) => {
    await forgetSession();
    queryClient.clear();
    setState({ session: null, notice });
  };
  return <SessionContext value={{ ...state, open, leave }}>{children}</SessionContext>;
}
