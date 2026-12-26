import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { ActivityIndicator, Alert } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";
import { hasErrorCode, toError } from "#/lib/api/client.ts";
import { checkSession, endSession } from "#/lib/session.ts";
import { useSession } from "#/lib/use-session.ts";

/** How often to look for a server that does not answer. */
const RETRY_MS = 10_000;

export default function HomeScreen() {
  const { session, leave } = useSession();
  const host = session ? new URL(session.origin).host : "";
  const check = useQuery({
    queryKey: ["session"],
    // Gives the error as data, because a query forgets its error as soon as it tries again.
    queryFn: session ? () => checkSession(session).then(() => null, toError) : skipToken,
    refetchInterval: ({ state }) => (state.data ? RETRY_MS : false),
  });
  const error = check.data ?? null;
  const hasEnded = hasErrorCode(error, "unauthorized");
  const signOut = useMutation({
    mutationFn: async () => {
      if (session) {
        await endSession(session);
      }
      await leave();
    },
  });

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the server ended the session, so the keychain must forget it
  useEffect(() => {
    if (hasEnded) {
      void leave({
        title: "This phone is no longer connected",
        error: `It was removed from ${host}, or not used for 30 days. Connect it again to go on.`,
      });
    }
  }, [hasEnded, host, leave]);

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
      {check.isPending ? <ActivityIndicator accessibilityLabel="Connecting" /> : null}
      {check.isSuccess && !error ? <BodyText>Connected to {host}.</BodyText> : null}
      {hasEnded ? null : (
        <ErrorAlert
          title={
            hasErrorCode(error, "unreachable")
              ? "Cannot reach your server"
              : "Could not check the connection"
          }
          error={error}
          action={
            <>
              <BodyText isMuted>{host}</BodyText>
              <Button
                label={check.isFetching ? "Trying…" : "Try again"}
                isDisabled={check.isFetching}
                onPress={() => void check.refetch()}
              />
            </>
          }
        />
      )}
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
