import { useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";

import NeutralScreen from "#/components/NeutralScreen.tsx";
import { authClient } from "#/lib/auth-client.ts";
import { clearClientAuthHint } from "#/lib/hint-cookies.ts";

export default function AuthSessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const hadSession = useRef(false);
  const [invalidating, setInvalidating] = useState(false);

  useEffect(() => {
    if (session) {
      hadSession.current = true;
      return;
    }

    if (!isPending && hadSession.current) {
      hadSession.current = false;
      clearClientAuthHint();
      setInvalidating(true);
      void router.navigate({ href: "/login", replace: true });
    }
  }, [session, isPending, router]);

  if (invalidating) {
    return <NeutralScreen />;
  }

  return children;
}
