import { useEffect, useRef } from "react";
import { usePostHog } from "@posthog/react";

import { authClient } from "#/lib/auth-client.ts";

export default function PostHogIdentify() {
  const posthog = usePostHog();
  const { data: session } = authClient.useSession();
  const identifiedUserId = useRef<string | null>(null);

  useEffect(() => {
    const user = session?.user;

    if (user) {
      if (identifiedUserId.current !== user.id) {
        posthog.identify(user.id, {
          email: user.email,
          name: user.name,
        });
        identifiedUserId.current = user.id;
      }

      return;
    }

    if (identifiedUserId.current) {
      posthog.reset();
      identifiedUserId.current = null;
    }
  }, [posthog, session?.user]);

  return null;
}
