import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { ActivityIndicator, Alert } from "react-native";

import { AiSettings } from "#/components/ai-settings.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { DeviceList } from "#/components/device-list.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { toError } from "#/lib/api/client.ts";
import { useConnection } from "#/lib/connection.ts";
import { checkSession, endSession } from "#/lib/session.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";
import { useSession } from "#/lib/use-session.ts";

/** How often to look for a server that does not answer. */
const RETRY_MS = 10_000;

export default function SettingsScreen() {
  const router = useRouter();
  const session = useConnection();
  const { leave } = useSession();
  const check = useQuery({
    queryKey: ["session"],
    // Gives the error as data, because a query forgets its error as soon as it tries again.
    queryFn: () => checkSession(session).then(() => null, toError),
    refetchInterval: ({ state }) => (state.data ? RETRY_MS : false),
  });
  const error = check.data ?? null;
  const onSessionEnd = useEffectEvent(useSessionEnd());
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the server can have ended the session
  useEffect(() => onSessionEnd(error), [error]);
  const signOut = useMutation({
    mutationFn: async () => {
      await endSession(session);
      await leave();
    },
  });

  const forget = () =>
    Alert.alert(
      "Sign out only on this phone?",
      "The server cannot be told. Also remove this phone from the list in the desktop app, under Settings, Account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void leave() },
      ],
    );

  return (
    <Page>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="xmark"
          accessibilityLabel="Close"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      {check.isPending ? <ActivityIndicator accessibilityLabel="Connecting" /> : null}
      {check.isSuccess && !error ? (
        <BodyText>Connected to {new URL(session.origin).host}.</BodyText>
      ) : null}
      <LoadError
        title="Could not check the connection"
        error={error}
        isRetrying={check.isFetching}
        onRetry={() => void check.refetch()}
      />
      {check.isSuccess && !error ? (
        <>
          <AiSettings />
          <DeviceList />
        </>
      ) : null}
      <Button
        label={signOut.isPending ? "Signing out…" : "Sign out"}
        isDisabled={signOut.isPending}
        onPress={() => signOut.mutate()}
      />
      <ErrorAlert
        title="Could not sign out"
        error={signOut.error}
        action={<Button label="Sign out only on this phone" onPress={forget} />}
      />
    </Page>
  );
}
