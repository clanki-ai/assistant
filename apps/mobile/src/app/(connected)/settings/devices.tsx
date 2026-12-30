import { useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { devicesQuery, getDeviceName, removeDevice } from "@clanki/client/data/account";
import { signOut } from "@clanki/client/data/session";
import { useMutation } from "@clanki/client/react";
import { Button } from "#/components/button.tsx";
import { ConnectDevice } from "#/components/connect-device.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { ActionRow, RowAction, RowGroup, RowText, Section } from "#/components/section.tsx";
import { confirm } from "#/lib/ask.ts";
import { formatDay, formatTime } from "@clanki/client/format-time";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { Device } from "@clanki/contracts/api/devices";

export default function DevicesScreen() {
  const devices = useScreenQuery(devicesQuery());
  const remove = useMutation(removeDevice);
  const signOutAll = useMutation(signOut);
  const [removed, setRemoved] = useState<string | null>(null);
  const hasRemoveError =
    remove.isPending || (remove.error && devices.data?.some(({ id }) => id === removed));

  const groups = [
    { title: "This phone", devices: devices.data?.filter(({ isCurrent }) => isCurrent) },
    {
      title: "Other devices",
      hint: devices.data?.some(({ kind, isCurrent }) => kind === "desktop" && !isCurrent)
        ? "The desktop app always keeps access."
        : undefined,
      devices: devices.data?.filter(({ isCurrent }) => !isCurrent),
    },
  ];

  return (
    <Page>
      {!devices.data && !devices.error ? (
        <ActivityIndicator accessibilityLabel="Loading the devices" />
      ) : null}
      <LoadError
        title="Could not load the devices"
        error={devices.data && hasRemoveError ? null : devices.error}
        isRetrying={devices.isReloading}
        onRetry={devices.reload}
      />
      {groups.map(({ title, hint, devices: shown }) =>
        shown && shown.length > 0 ? (
          <Section key={title} title={title} hint={hint}>
            <RowGroup>
              {shown.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  isRemoving={remove.isPending && removed === device.id}
                  isDisabled={remove.isPending}
                  error={removed === device.id ? remove.error : null}
                  onRemove={() => {
                    setRemoved(device.id);
                    remove.run(device.id);
                  }}
                />
              ))}
            </RowGroup>
          </Section>
        ) : null,
      )}
      {devices.data ? <ConnectDevice devices={devices.data} /> : null}
      {devices.data ? (
        <Section title="All devices">
          <ErrorAlert title="Could not sign out everywhere" error={signOutAll.error} />
          <RowGroup>
            <ActionRow
              isDestructive
              title={signOutAll.isPending ? "Signing out…" : "Sign out everywhere"}
              detail="Every device then needs a new link, except the desktop app on the computer that runs Clanki"
              isDisabled={signOutAll.isPending}
              onPress={() =>
                confirm({
                  title: "Sign out everywhere?",
                  message: "This phone also needs a new link then.",
                  action: "Sign out",
                  onConfirm: () => signOutAll.run({ everywhere: true }),
                })
              }
            />
          </RowGroup>
        </Section>
      ) : null}
    </Page>
  );
}

type DeviceRowProps = {
  device: Device;
  isRemoving: boolean;
  isDisabled: boolean;
  error: Error | null;
  onRemove: () => void;
};

function DeviceRow({ device, isRemoving, isDisabled, error, onRemove }: DeviceRowProps) {
  const colors = useColors();
  const name = getDeviceName(device);
  // The desktop app would come back at once.
  const canRemove = device.kind !== "desktop" && !device.isCurrent;

  const ask = () =>
    confirm({
      title: `Remove ${name}?`,
      message: "It loses access at once.",
      action: "Remove",
      onConfirm: onRemove,
    });

  return (
    <View
      style={{ paddingVertical: 12, paddingHorizontal: 16, gap: 12, backgroundColor: colors.card }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <RowText
          title={name}
          detail={
            device.isCurrent
              ? `Added ${formatTime(device.createdAt)}`
              : `Added ${formatTime(device.createdAt)}\nLast used ${formatDay(device.lastUsedAt)}`
          }
        />
        {canRemove ? (
          <RowAction
            isDestructive
            label={isRemoving ? "Removing…" : "Remove"}
            spokenLabel={`Remove ${name}`}
            isDisabled={isDisabled}
            onPress={ask}
          />
        ) : null}
      </View>
      <ErrorAlert
        title={`Could not remove ${name}`}
        error={error}
        action={<Button label="Try again" onPress={onRemove} />}
      />
    </View>
  );
}
