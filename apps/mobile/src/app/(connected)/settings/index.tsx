import { nativeApplicationVersion } from "expo-application";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";

import { getServices } from "@clanki/client/connections";
import { devicesQuery } from "@clanki/client/data/account";
import { aiSettingsQuery, providersQuery } from "@clanki/client/data/ai-provider";
import { integrationsQuery } from "@clanki/client/data/integrations";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { notesQuery } from "@clanki/client/data/notes";
import { notificationsQuery } from "@clanki/client/data/notifications";
import { leaveSession, sessionQuery, signOut } from "@clanki/client/data/session";
import { spacesQuery } from "@clanki/client/data/spaces";
import { getTimeZoneLabel, timeZoneQuery } from "@clanki/client/data/time-zone";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { choose } from "#/lib/ask.ts";
import { useConnection } from "#/lib/connection.ts";
import { useModelName } from "#/lib/model-name.ts";
import { getServerName } from "#/lib/server-name.ts";
import { getThemeMode, setThemeMode, type ThemeMode } from "#/lib/theme-mode.ts";
import { useUpdateNotice } from "#/lib/update-notice.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const THEMES: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "System" },
];

export default function SettingsScreen() {
  const router = useRouter();
  const name = getServerName(useConnection());
  const { data: info, error, reload, isReloading } = useScreenQuery(sessionQuery());
  const end = useMutation(signOut);
  const leave = useMutation(leaveSession);
  const isConnected = info !== undefined && !error;

  const notes = useScreenQuery(notesQuery());
  const timeZone = useScreenQuery(timeZoneQuery());
  const notifications = useScreenQuery(notificationsQuery());
  const devices = useScreenQuery(devicesQuery());
  const spaces = useScreenQuery(spacesQuery());
  const providers = useProvidersValue();
  const services = useServicesValue();
  const updateNotice = useUpdateNotice();
  const [theme, setTheme] = useState(getThemeMode);

  const askToForget = () =>
    Alert.alert(
      "Sign out only on this phone?",
      "Your Clanki does not hear about this. Also remove this phone in Settings on another device.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => leave.run() },
      ],
    );
  const askToSignOut = () =>
    Alert.alert("Sign out?", "To connect this phone again, you need a new code or link.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => end.run({}, { onError: askToForget }),
      },
    ]);

  return (
    <Page>
      <LoadError
        title="Could not check the connection"
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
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
            icon="powerplug"
            title="Connections"
            {...services}
            onPress={() => router.push("/settings/services")}
          />
          <ActionRow
            isLink
            icon="person.2"
            title="Sharing"
            {...describe(spaces, ({ length }) => describeCount(length))}
            onPress={() => router.push("/settings/sharing")}
          />
          <ActionRow
            isLink
            icon="note.text"
            title="Notes"
            {...describe(notes, ({ length }) => describeCount(length))}
            onPress={() => router.push("/settings/notes")}
          />
          <ActionRow
            isLink
            icon="clock"
            title="Time zone"
            {...describe(timeZone, ({ chosen }) => getTimeZoneLabel(chosen))}
            onPress={() => router.push("/settings/time-zone")}
          />
        </RowGroup>
      </Section>
      <Section title="This phone">
        <RowGroup>
          <ActionRow
            isLink
            icon="bell"
            title="Notifications"
            {...describe(notifications, ({ isOn }) => (isOn ? "On" : "Off"))}
            onPress={() => router.push("/settings/notifications")}
          />
          <ActionRow
            isChoice
            icon="circle.lefthalf.filled"
            title="Theme"
            value={THEMES.find(({ value }) => value === theme)?.label}
            onPress={() =>
              choose("Theme", THEMES, (mode) => {
                setThemeMode(mode);
                setTheme(mode);
              })
            }
          />
          <ActionRow
            isLink
            icon="info.circle"
            title="About"
            value={nativeApplicationVersion ?? undefined}
            attention={updateNotice}
            onPress={() => router.push("/settings/about")}
          />
        </RowGroup>
      </Section>
      <Section title={isConnected ? `Connected to ${name}` : "Connection"}>
        <View style={{ gap: 12 }}>
          {/* Below the rows, it would be off the screen. */}
          <ErrorAlert title="Could not sign out" error={end.error} />
          <RowGroup>
            <ActionRow
              isLink
              icon="laptopcomputer.and.iphone"
              title="Devices with access"
              {...describe(devices, ({ length }) => describeCount(length))}
              onPress={() => router.push("/settings/devices")}
            />
            <ActionRow
              isDestructive
              icon="rectangle.portrait.and.arrow.right"
              title={end.isPending ? "Signing out…" : "Sign out"}
              isDisabled={end.isPending}
              // Without the computer, signing out there can only fail.
              onPress={error ? askToForget : askToSignOut}
            />
          </RowGroup>
        </View>
      </Section>
    </Page>
  );
}

type Loaded<A> = { data: A | undefined; error: Error | null };
type RowState = { value?: string; isLoading?: boolean; isAlert?: boolean };

/** The page behind the row says what went wrong. */
function describe<A>({ data, error }: Loaded<A>, toText: (data: A) => string): RowState {
  if (error) {
    return { value: "Could not load" };
  }
  return data === undefined ? { isLoading: true } : { value: toText(data) };
}

function useProvidersValue(): RowState {
  const { data: providers, error } = useScreenQuery(providersQuery());
  const settings = useScreenQuery(aiSettingsQuery());
  const model = useModelName(providers ?? [], settings.data?.chat ?? null);

  if (error) {
    return { value: "Could not load" };
  }
  if (!providers) {
    return { isLoading: true };
  }
  const states = new Set(providers.map(({ status }) => status.state));
  if (states.has("ready")) {
    return describe(settings, () => model ?? "Choose a model");
  }
  return states.has("signed-out")
    ? { value: "Sign in needed", isAlert: true }
    : { value: "Not available", isAlert: true };
}

const describeCount = (count: number) => (count === 0 ? "None" : String(count));

function useServicesValue(): RowState {
  const integrations = useScreenQuery(integrationsQuery());
  const servers = useScreenQuery(mcpServersQuery());

  if (integrations.error || servers.error) {
    return { value: "Could not load" };
  }
  if (!integrations.data || !servers.data) {
    return { isLoading: true };
  }
  const { connected } = getServices({
    integrations: integrations.data,
    servers: servers.data,
    canConnect: true,
  });
  return connected.some(({ status }) => status?.type === "needs-attention")
    ? { value: "Needs attention", isAlert: true }
    : { value: describeCount(connected.length) };
}
