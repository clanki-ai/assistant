import { useEffect, useRef } from "react";
import * as Sentry from "@sentry/tanstackstart-react";

import { authClient } from "#/lib/auth-client.ts";
import { isSentryConfigured } from "#/lib/sentry/config.ts";

export default function SentryIdentify() {
  const { data: session } = authClient.useSession();
  const identifiedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!isSentryConfigured()) {
      return;
    }

    const user = session?.user;

    if (user) {
      if (identifiedUserId.current !== user.id) {
        Sentry.setUser({
          id: user.id,
          email: user.email,
          username: user.name,
        });
        identifiedUserId.current = user.id;
      }

      return;
    }

    if (identifiedUserId.current) {
      Sentry.setUser(null);
      identifiedUserId.current = null;
    }
  }, [session?.user]);

  return null;
}
