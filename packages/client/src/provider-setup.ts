import { useEffect, useEffectEvent } from "react";

import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";

import { cancelInstall, followInstall, setUpProvider } from "./data/ai-provider.ts";
import { useMutation } from "./react.ts";

/** Installs or updates the program that an AI needs, which can also run for another screen. */
export function useProviderSetup({ name, status, install }: ProviderInfo) {
  const setUp = useMutation(setUpProvider);
  const follow = useMutation(followInstall);
  const stop = useMutation(cancelInstall);

  const isInstalling = install?.state === "running";
  const followNow = useEffectEvent(() => {
    // It waits for the end itself.
    if (!setUp.isPending) {
      follow.run(name);
    }
  });
  const stopFollowing = useEffectEvent(() => follow.cancel());
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds the request while it installs
  useEffect(() => {
    if (isInstalling) {
      followNow();
    }
    return () => stopFollowing();
  }, [isInstalling]);

  const setup = status.state === "unavailable" && !isInstalling ? (status.setup ?? null) : null;
  const firstLabel = setup === "update" ? "Update" : "Set up";
  const label = install?.state === "failed" ? "Try again" : firstLabel;
  return {
    isInstalling,
    /** Null when there is nothing to install or update. */
    setup,
    label: setUp.isPending ? "Starting…" : label,
    isStarting: setUp.isPending,
    error: setUp.error ?? (install?.state === "failed" ? install.message : null),
    /** Goes on with the sign-in, or with null when an earlier one still counts. */
    start: (onSuccess?: (signIn: SignInStepInfo | null) => void) =>
      setUp.run(name, onSuccess ? { onSuccess } : {}),
    cancel: () => {
      // Or it would say that the setup failed.
      setUp.cancel();
      follow.cancel();
      stop.run(name);
    },
    isCancelling: stop.isPending,
    cancelError: stop.error,
  };
}
