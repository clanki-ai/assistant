import { authenticateAsync } from "expo-local-authentication";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Share, View } from "react-native";
import Animated from "react-native-reanimated";

import { getDeviceName, replacePairingLink, usesTailscale } from "@clanki/client/data/account";
import { useMutation } from "@clanki/client/react";
import type { Device, PairingLink } from "@clanki/contracts/api/devices";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { QrCode } from "#/components/qr-code.tsx";
import { ActionRow, InfoRow, RowGroup, RowText, Section } from "#/components/section.tsx";
import { fadeIn, usePopIn } from "#/lib/motion.ts";
import { useColors } from "#/lib/theme.ts";
import { formatTime } from "@clanki/client/format-time";

/** `known` are the devices from before the link. */
type Shown = { link: PairingLink; known: ReadonlySet<string> };

/** Someone who holds this phone for a moment could otherwise give their own device lasting access. */
async function confirmOwner(): Promise<"confirmed" | "cancelled"> {
  const result = await authenticateAsync({ promptMessage: "Connect a device to your Clanki" });
  if (result.success) {
    return "confirmed";
  }
  switch (result.error) {
    case "user_cancel":
    case "system_cancel":
    case "app_cancel":
      return "cancelled";
    case "passcode_not_set":
      throw new Error("Set a passcode in the settings of this phone first.");
    default:
      throw new Error("This phone could not check that it is you. Try again.");
  }
}

export function ConnectDevice({ devices }: { devices: readonly Device[] }) {
  const create = useMutation(replacePairingLink);
  const [shown, setShown] = useState<Shown | null>(null);
  const [checkError, setCheckError] = useState<Error | null>(null);
  const added = shown && devices.find(({ id }) => !shown.known.has(id));

  const connect = async () => {
    setCheckError(null);
    create.reset();
    try {
      if ((await confirmOwner()) === "cancelled") {
        return;
      }
    } catch (error) {
      setCheckError(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const known = new Set(devices.map(({ id }) => id));
    create.run(shown?.link ?? null, { onSuccess: (link) => setShown({ link, known }) });
  };

  return (
    <Section title="New device">
      <ErrorAlert title="Could not make a link" error={checkError ?? create.error} />
      <RowGroup>
        {added ? (
          <ConnectedRow name={getDeviceName(added)} />
        ) : shown ? (
          <DeviceLink link={shown.link} />
        ) : null}
        <ActionRow
          icon="plus"
          title={create.isPending ? "Making a link…" : shown ? "New link" : "Connect a device"}
          detail={
            shown ? undefined : "Your own phone or computer. It can then see and do everything."
          }
          isDisabled={create.isPending}
          onPress={() => void connect()}
        />
      </RowGroup>
    </Section>
  );
}

function ConnectedRow({ name }: { name: string }) {
  const colors = useColors();
  const popIn = usePopIn(0.7);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingVertical: 16,
        paddingHorizontal: 16,
        backgroundColor: colors.card,
      }}
    >
      <Animated.View
        entering={popIn}
        style={{
          width: 36,
          height: 36,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 18,
          backgroundColor: colors.success,
        }}
      >
        <SymbolView name="checkmark" size={18} weight="semibold" tintColor={colors.text} />
      </Animated.View>
      <Animated.View
        accessible
        entering={fadeIn(200).delay(60)}
        style={{ flex: 1, flexDirection: "row" }}
      >
        <RowText
          title={`${name} is connected`}
          detail="If it is not yours, remove it from the list."
        />
      </Animated.View>
    </View>
  );
}

function DeviceLink({ link }: { link: PairingLink }) {
  const { href, expiresAt } = link;
  return (
    <InfoRow
      title="Link for your device"
      detail={[
        usesTailscale(link) ? "Connect Tailscale on the other device first." : null,
        "On a phone, scan this code in the Clanki app.",
        "On a computer, choose “Connect to my Clanki” in the Clanki app, at the first start or in the Connection menu, and paste the link.",
        `It works once, until ${formatTime(expiresAt)}.`,
      ]
        .filter((text) => text !== null)
        .join("\n\n")}
    >
      <QrCode text={href} label="Code that connects a device" />
      <Button
        isPrimary
        isSmall
        label="Send link"
        onPress={() => void Share.share({ message: href })}
      />
    </InfoRow>
  );
}
