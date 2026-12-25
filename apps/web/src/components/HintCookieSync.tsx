import { useEffect } from "react";

import { authClient } from "#/lib/auth-client.ts";
import { clearClientAuthHint, writeClientAuthHint } from "#/lib/hint-cookies.ts";

export default function HintCookieSync() {
  const { data: session } = authClient.useSession();

  useEffect(() => {
    if (session?.user) {
      writeClientAuthHint({
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? undefined,
      });
      return;
    }

    clearClientAuthHint();
  }, [session]);

  return null;
}
