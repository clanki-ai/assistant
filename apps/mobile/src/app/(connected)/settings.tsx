import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, Alert } from "react-native";

import { leaveSession, reloadSession, sessionQuery, signOut } from "@clanki/client/data/session";
import { useMutation } from "@clanki/client/react";
import { AiSettings } from "#/components/ai-settings.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { DeviceList } from "#/components/device-list.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { NotificationSettings } from "#/components/notification-settings.tsx";
import { Page } from "#/components/page.tsx";
import { useConnection } from "#/lib/connection.ts";
import { getServerName } from "#/lib/server-name.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SettingsScreen() {
  const router = useRouter();
  const name = getServerName(useConnection());
  const { data: info, error } = useScreenQuery(sessionQuery());
  const retry = useMutation(reloadSession);
  const end = useMutation(signOut);
  const leave = useMutation(leaveSession);

  const forget = () =>
    Alert.alert(
      "Sign out only on this phone?",
      "The server cannot be told. Also remove this phone from the list in the desktop app, under Settings, Account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => leave.run() },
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
      {!info && !error ? <ActivityIndicator accessibilityLabel="Connecting" /> : null}
      {info && !error ? <BodyText>Connected to {name}.</BodyText> : null}
      <LoadError
        title="Could not check the connection"
        error={error}
        isRetrying={retry.isPending}
        onRetry={retry.run}
      />
      {info && !error ? (
        <>
          <AiSettings />
          <NotificationSettings />
          <DeviceList />
        </>
      ) : null}
      <Button
        label={end.isPending ? "Signing out…" : "Sign out"}
        isDisabled={end.isPending}
        onPress={() => end.run({})}
      />
      <ErrorAlert
        title="Could not sign out"
        error={end.error}
        action={<Button label="Sign out only on this phone" onPress={forget} />}
      />
    </Page>
  );
}
