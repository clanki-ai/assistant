import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import { useRouter } from "expo-router";
import { createdAt, isEmbeddedLaunch, updateId, useUpdates } from "expo-updates";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";

import {
  desktopUpdateQuery,
  diskSpaceQuery,
  lookForUpdateQuery,
  switchAutomaticUpdates,
  updateComputer,
} from "@clanki/client/data/account";
import { describeDiskSpace } from "@clanki/client/disk-space";
import { Refused } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, InfoRow, RowGroup, Section, SwitchRow } from "#/components/section.tsx";
import { hasUnfinishedInput, restartToUpdate } from "#/lib/app-update.ts";
import { useSpace } from "#/lib/connection.ts";
import { formatTimeAlone } from "@clanki/client/format-time";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Enough to find it on expo.dev. */
const SHORT_ID = 8;

export default function AboutScreen() {
  const router = useRouter();
  const isGuest = useSpace() !== null;
  return (
    <Page>
      <PhoneSection />
      {isGuest ? null : <ComputerSection />}
      <Section title="Legal">
        <RowGroup>
          <ActionRow
            isLink
            icon="doc.text"
            title="Open source licenses"
            onPress={() => router.push("/settings/licenses")}
          />
        </RowGroup>
      </Section>
    </Page>
  );
}

function PhoneSection() {
  const { isUpdatePending, isRestarting } = useUpdates();
  const [error, setError] = useState<string | null>(null);

  const restart = () => {
    setError(null);
    restartToUpdate().catch(() =>
      setError("Close Clanki and open it again to use the new version."),
    );
  };
  const ask = () => {
    if (!hasUnfinishedInput()) {
      restart();
      return;
    }
    Alert.alert("Restart Clanki?", "You will lose what you wrote but did not send.", [
      { text: "Cancel", style: "cancel" },
      { text: "Restart", style: "destructive", onPress: restart },
    ]);
  };

  return (
    <Section title="This phone">
      <RowGroup>
        {/* Not the version in the configuration, which an update brings along. */}
        <InfoRow title="App" value={`${nativeApplicationVersion} (${nativeBuildVersion})`} />
        <UpdateRow />
        {isUpdatePending ? (
          <ActionRow
            icon="arrow.down.circle"
            title="Restart to update"
            detail="A new version is ready"
            isDisabled={isRestarting}
            onPress={ask}
          />
        ) : null}
      </RowGroup>
      <ErrorAlert title="Could not restart Clanki" error={error} />
    </Section>
  );
}

function ComputerSection() {
  const { data: update, error, ...version } = useScreenQuery(desktopUpdateQuery());
  useScreenQuery(lookForUpdateQuery());
  const { data: space, error: spaceError, ...disk } = useScreenQuery(diskSpaceQuery());
  const install = useMutation(updateComputer);
  const switchAutomatic = useMutation(switchAutomaticUpdates);

  // It runs from source, without the desktop app, so its owner updates it in another way. It is also too
  // old to tell its disk space.
  if (update === null && space === null) {
    return null;
  }
  const ask = () =>
    Alert.alert(
      "Restart your Clanki?",
      "It is away for a minute or two. Chats and automations that are running will stop.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Restart", onPress: () => install.run() },
      ],
    );
  // It can still come back later, and then has no newer version any more.
  const updateError = update?.version ? install.error : null;
  // Before 0.1.6, only the desktop app itself could ask.
  const isTooOld = error instanceof Refused && error.code === "forbidden";

  return (
    <Section title="Your Clanki">
      <View style={{ gap: 12 }}>
        {update === undefined && !error ? (
          <ActivityIndicator accessibilityLabel="Loading the version" />
        ) : null}
        {/* While it restarts, it cannot be reached. */}
        {install.isPending || updateError || isTooOld ? null : (
          <LoadError
            title="Could not load the version"
            error={error}
            isRetrying={version.isReloading}
            onRetry={version.reload}
          />
        )}
        {/* When the version did not load either, the alert above says why. */}
        {install.isPending || error ? null : (
          <LoadError
            title="Could not load the disk space"
            error={spaceError}
            isRetrying={disk.isReloading}
            onRetry={disk.reload}
          />
        )}
        <ErrorAlert title="Could not finish the update" error={updateError} />
        {update?.hasFailed && !install.isPending && !updateError ? (
          <ErrorAlert
            title="The update did not work"
            error={`Clanki went back to version ${update.current}. Your data is still there.`}
          />
        ) : null}
        {isTooOld ? (
          <RowGroup>
            <InfoRow
              title="Update Clanki on the computer that runs it"
              detail="After that, you can also update it from here."
            />
          </RowGroup>
        ) : null}
        {update ? (
          <RowGroup>
            <InfoRow title="Clanki" value={update.current ?? "From source"} />
            {!update.current || update.version || update.hasFailed ? null : update.isLooking ? (
              <InfoRow isLoading title="Looking for a newer version…" />
            ) : (
              <InfoRow title="Up to date" />
            )}
            {update.version ? (
              <>
                <InfoRow
                  title={`Version ${update.version} is ready`}
                  detail={update.notes?.replaceAll("**", "")}
                />
                <ActionRow
                  icon="arrow.down.circle"
                  title={install.isPending ? "Updating…" : "Restart to update"}
                  isDisabled={install.isPending}
                  onPress={ask}
                />
              </>
            ) : null}
            {update.isAutomatic === undefined ? null : (
              <SwitchRow
                title="Update automatically"
                detail="At night, when Clanki is not busy"
                isOn={update.isAutomatic}
                isChanging={switchAutomatic.isPending}
                onChange={(isOn) => switchAutomatic.run(isOn)}
              >
                <ErrorAlert
                  title="Could not change automatic updates"
                  error={switchAutomatic.error}
                />
              </SwitchRow>
            )}
          </RowGroup>
        ) : null}
        {space ? (
          <RowGroup>
            <InfoRow title="Disk space" value={describeDiskSpace(space)} />
          </RowGroup>
        ) : null}
      </View>
    </Section>
  );
}

/** Which JavaScript runs, because an update replaces it without changing the version of the app. */
function UpdateRow() {
  if (__DEV__) {
    return <InfoRow title="Update" value="From a development server" />;
  }
  if (isEmbeddedLaunch || !updateId) {
    return <InfoRow title="Update" value="Came with the app" />;
  }
  return (
    <InfoRow
      title="Update"
      detail={createdAt ? formatTimeAlone(createdAt) : undefined}
      value={updateId.slice(0, SHORT_ID)}
    />
  );
}
