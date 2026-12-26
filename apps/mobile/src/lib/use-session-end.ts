import { hasErrorCode } from "#/lib/api/client.ts";
import { useSession } from "#/lib/use-session.ts";

/** Gives a function for errors of the server, which forgets a session that the server ended. */
export function useSessionEnd(): (error: unknown) => void {
  const { session, leave } = useSession();
  return (error) => {
    if (session && hasErrorCode(error, "unauthorized")) {
      const { host } = new URL(session.origin);
      void leave({
        title: "This phone is no longer connected",
        error: `It was removed from ${host}, or not used for 30 days. Connect it again to go on.`,
      });
    }
  };
}
