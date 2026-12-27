import { nativeApplicationVersion } from "expo-application";
import { useRouter } from "expo-router";
import { ActivityIndicator, Alert, View } from "react-native";

import { devicesQuery } from "@clanki/client/data/account";
import { aiSettingsQuery, providersQuery } from "@clanki/client/data/ai-provider";
import { notesQuery } from "@clanki/client/data/notes";
import { notificationsQuery } from "@clanki/client/data/notifications";
import { leaveSession, reloadSession, sessionQuery, signOut } from "@clanki/client/data/session";
import { useMutation } from "@clanki/client/react";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { useConnection } from "#/lib/connection.ts";
import { useModelName } from "#/lib/model-name.ts";
import { getServerName } from "#/lib/server-name.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SettingsScreen() {
  const router = useRouter();
  const name = getServerName(useConnection());
  const { data: info, error } = useScreenQuery(sessionQuery());
  const retry = useMutation(reloadSession);
  const end = useMutation(signOut);
  const leave = useMutation(leaveSession);
  const isConnected = info !== undefined && !error;

  const notes = useScreenQuery(notesQuery());
  const notifications = useScreenQuery(notificationsQuery());
  const devices = useScreenQuery(devicesQuery());
  const providers = useProvidersValue();

  const askToSignOut = () =>
    Alert.alert("Sign out?", "To connect this phone again, you need a new code or link.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => end.run({}) },
    ]);
  const forget = () =>
    Alert.alert(
      "Sign out only on this phone?",
      "Clanki on your computer does not hear about this. Also remove this phone from the list in the desktop app, under Settings, Account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => leave.run() },
      ],
    );

  return (
    <Page>
      {!info && !error ? <ActivityIndicator accessibilityLabel="Connecting" /> : null}
      <LoadError
        title="Could not check the connection"
        error={error}
        isRetrying={retry.isPending}
        onRetry={retry.run}
      />
      <Section title="Assistant">
        <RowGroup>
          <ActionRow
            isLink
            icon="cpu"
            title="AI"
            {...providers}
            onPress={() => router.push("/settings/providers")}
          />
          <ActionRow
            isLink
            icon="note.text"
            title="Notes"
            value={describe(notes, ({ length }) => String(length))}
            onPress={() => router.push("/settings/notes")}
          />
        </RowGroup>
      </Section>
      <Section title="This phone">
        <RowGroup>
          <ActionRow
            isLink
            icon="bell"
            title="Notifications"
            value={describe(notifications, ({ isOn }) => (isOn ? "On" : "Off"))}
            onPress={() => router.push("/settings/notifications")}
          />
          <ActionRow
            isLink
            icon="info.circle"
            title="About"
            value={nativeApplicationVersion ?? undefined}
            onPress={() => router.push("/settings/about")}
          />
        </RowGroup>
      </Section>
      <Section title={isConnected ? `Connected to ${name}` : "Connection"}>
        <View style={{ gap: 12 }}>
          {/* Below the rows, it would be off the screen. */}
          <ErrorAlert
            title="Could not sign out"
            error={end.error}
            action={<Button label="Sign out only on this phone" onPress={forget} />}
          />
          <RowGroup>
            <ActionRow
              isLink
              icon="laptopcomputer.and.iphone"
              title="Devices with access"
              value={describe(devices, ({ length }) => String(length))}
              onPress={() => router.push("/settings/devices")}
            />
            <ActionRow
              icon="rectangle.portrait.and.arrow.right"
              title={end.isPending ? "Signing out…" : "Sign out"}
              isDisabled={end.isPending}
              onPress={askToSignOut}
            />
          </RowGroup>
        </View>
      </Section>
    </Page>
  );
}

type Loaded<A> = { data: A | undefined; error: Error | null };

/** The page behind the row says what went wrong. */
function describe<A>({ data, error }: Loaded<A>, toText: (data: A) => string) {
  if (error) {
    return "Could not load";
  }
  return data === undefined ? undefined : toText(data);
}

function useProvidersValue(): { value: string | undefined; isAlert?: boolean } {
  const { data: providers, error } = useScreenQuery(providersQuery());
  const settings = useScreenQuery(aiSettingsQuery());
  const model = useModelName(providers ?? [], settings.data?.chat ?? null);

  if (error) {
    return { value: "Could not load" };
  }
  if (!providers) {
    return { value: undefined };
  }
  const states = new Set(providers.map(({ status }) => status.state));
  if (states.has("ready")) {
    return { value: describe(settings, () => model ?? "Choose a model") };
  }
  return states.has("signed-out")
    ? { value: "Sign in needed", isAlert: true }
    : { value: "Not available", isAlert: true };
}
