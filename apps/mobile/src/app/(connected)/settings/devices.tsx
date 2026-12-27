import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

import {
  devicesQuery,
  getDeviceName,
  reloadDevices,
  removeDevice,
} from "@clanki/client/data/account";
import { useMutation } from "@clanki/client/react";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { RowGroup, RowText, Section } from "#/components/section.tsx";
import { formatTime } from "#/lib/format-time.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { Device } from "@clanki/contracts/api/devices";

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export default function DevicesScreen() {
  const devices = useScreenQuery(devicesQuery());
  const reload = useMutation(reloadDevices);
  const remove = useMutation(removeDevice);
  const [removed, setRemoved] = useState<string | null>(null);
  const hasRemoveError =
    remove.isPending || (remove.error && devices.data?.some(({ id }) => id === removed));

  const groups = [
    { title: "This phone", devices: devices.data?.filter(({ isCurrent }) => isCurrent) },
    { title: "Other devices", devices: devices.data?.filter(({ isCurrent }) => !isCurrent) },
  ];

  return (
    <Page>
      {!devices.data && !devices.error ? (
        <ActivityIndicator accessibilityLabel="Loading the devices" />
      ) : null}
      <LoadError
        title="Could not load the devices"
        error={devices.data && hasRemoveError ? null : devices.error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {groups.map(({ title, devices: shown }) =>
        shown && shown.length > 0 ? (
          <Section key={title} title={title}>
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
    Alert.alert(`Remove ${name}?`, "It loses access at once.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: onRemove },
    ]);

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
              : `Added ${formatTime(device.createdAt)}\nLast used ${day.format(device.lastUsedAt)}`
          }
        />
        {canRemove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            disabled={isDisabled}
            hitSlop={12}
            onPress={ask}
            style={({ pressed }) => ({ opacity: isDisabled || pressed ? 0.5 : 1 })}
          >
            <Text style={{ color: colors.error, fontSize: 17 }}>
              {isRemoving ? "Removing…" : "Remove"}
            </Text>
          </Pressable>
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
